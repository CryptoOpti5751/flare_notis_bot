const fs = require("fs");
const path = require("path");
const sqlite3 = require("sqlite3").verbose();
const log = require("./log");
const { DEFAULT_CURRENCY, normalizeCurrency } = require("./currency");

const CLOUD_DB_PATH = "/cursor/stores/user/flare_notis_bot/watchers.db";
const LOCK_STALE_MS = 30_000;

function resolveDbPath(env = process.env, existsSync = fs.existsSync) {
  if (env.DB_PATH) {
    return env.DB_PATH;
  }
  if (env.WATCHERS_DB_PATH) {
    return env.WATCHERS_DB_PATH;
  }
  if (existsSync("/cursor/stores/user")) {
    return CLOUD_DB_PATH;
  }
  return path.resolve(process.cwd(), "watchers.db");
}

function run(db, sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function onRun(err) {
      if (err) {
        reject(err);
        return;
      }
      resolve({ changes: this.changes, lastID: this.lastID });
    });
  });
}

function get(db, sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(row);
    });
  });
}

function all(db, sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(rows || []);
    });
  });
}

function exec(db, sql) {
  return new Promise((resolve, reject) => {
    db.exec(sql, (err) => (err ? reject(err) : resolve()));
  });
}

async function migrate(db) {
  await exec(
    db,
    `
    CREATE TABLE IF NOT EXISTS watchers (
      chatId TEXT,
      address TEXT,
      nickname TEXT,
      p_address TEXT,
      cross_chain_alerts INTEGER NOT NULL DEFAULT 1,
      UNIQUE(chatId, address)
    );
    CREATE TABLE IF NOT EXISTS notified_transactions (
      chatId TEXT,
      txHash TEXT,
      notifiedAt INTEGER,
      sent INTEGER NOT NULL DEFAULT 0,
      UNIQUE(chatId, txHash)
    );
    CREATE TABLE IF NOT EXISTS bot_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS instance_lock (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      owner TEXT NOT NULL,
      heartbeat INTEGER NOT NULL
    );
    `
  );

  const columns = await all(db, "PRAGMA table_info(notified_transactions)");
  if (!columns.some((column) => column.name === "sent")) {
    await run(
      db,
      "ALTER TABLE notified_transactions ADD COLUMN sent INTEGER NOT NULL DEFAULT 1"
    );
  }

  const watcherColumns = await all(db, "PRAGMA table_info(watchers)");
  if (!watcherColumns.some((column) => column.name === "p_address")) {
    await run(db, "ALTER TABLE watchers ADD COLUMN p_address TEXT");
  }
  if (!watcherColumns.some((column) => column.name === "cross_chain_alerts")) {
    await run(
      db,
      "ALTER TABLE watchers ADD COLUMN cross_chain_alerts INTEGER NOT NULL DEFAULT 1"
    );
  }

  const notifiedColumns = await all(db, "PRAGMA table_info(notified_transactions)");
  if (!notifiedColumns.some((column) => column.name === "watchAddress")) {
    await run(
      db,
      "ALTER TABLE notified_transactions ADD COLUMN watchAddress TEXT NOT NULL DEFAULT ''"
    );
    await run(
      db,
      `CREATE TABLE notified_transactions_v2 (
        chatId TEXT,
        txHash TEXT,
        watchAddress TEXT NOT NULL DEFAULT '',
        notifiedAt INTEGER,
        sent INTEGER NOT NULL DEFAULT 0,
        UNIQUE(chatId, txHash, watchAddress)
      )`
    );
    await run(
      db,
      `INSERT INTO notified_transactions_v2 (chatId, txHash, watchAddress, notifiedAt, sent)
       SELECT chatId, txHash, '', notifiedAt, sent FROM notified_transactions`
    );
    await run(db, "DROP TABLE notified_transactions");
    await run(db, "ALTER TABLE notified_transactions_v2 RENAME TO notified_transactions");
  }

  await normalizeWatchersTable(db);
}

function pickPreferredWatch(existing, candidate) {
  if (!existing) {
    return candidate;
  }
  const merged = { ...existing };
  if (!merged.nickname && candidate.nickname) {
    merged.nickname = candidate.nickname;
  }
  if (!merged.p_address && candidate.p_address) {
    merged.p_address = candidate.p_address;
  }
  if (
    merged.cross_chain_alerts === 0 &&
    candidate.cross_chain_alerts != null &&
    candidate.cross_chain_alerts !== 0
  ) {
    merged.cross_chain_alerts = candidate.cross_chain_alerts;
  }
  return merged;
}

function crossChainStatePrefix(chatId, address) {
  const addr = address ? String(address).toLowerCase() : "";
  return `cross:${String(chatId).trim()}:${addr}`;
}

async function clearCrossChainStateForChat(db, chatId, address = null) {
  const id = String(chatId).trim();
  const prefix = crossChainStatePrefix(chatId, address || "");
  const pattern = address ? `${prefix}%` : `cross:${id}:%`;
  await run(db, "DELETE FROM bot_state WHERE key LIKE ?", [pattern]);
  const stakePattern = address
    ? `stake:r1:${id}:${String(address).toLowerCase()}%`
    : `stake:r1:${id}:%`;
  await run(db, "DELETE FROM bot_state WHERE key LIKE ?", [stakePattern]);
}

/**
 * Lowercase addresses, string chatIds, and dedupe (chatId, address) rows.
 */
async function normalizeWatchersTable(db) {
  const rows = await all(
    db,
    "SELECT rowid, chatId, address, nickname, p_address, cross_chain_alerts FROM watchers ORDER BY rowid"
  );
  if (!rows.length) {
    return { changed: false, count: 0 };
  }

  const byChatAddr = new Map();
  for (const row of rows) {
    const chatId = String(row.chatId).trim();
    const address = String(row.address).toLowerCase();
    if (!ethersIsAddress(address)) {
      continue;
    }
    const key = `${chatId}\0${address}`;
    const crossChainAlerts =
      row.cross_chain_alerts == null || Number(row.cross_chain_alerts) !== 0 ? 1 : 0;
    const candidate = {
      chatId,
      address,
      nickname: row.nickname || null,
      p_address: row.p_address || null,
      cross_chain_alerts: crossChainAlerts,
    };
    byChatAddr.set(key, pickPreferredWatch(byChatAddr.get(key), candidate));
  }

  let needsWrite = byChatAddr.size !== rows.length;
  if (!needsWrite) {
    for (const row of rows) {
      const chatId = String(row.chatId).trim();
      const address = String(row.address).toLowerCase();
      if (chatId !== String(row.chatId) || address !== String(row.address)) {
        needsWrite = true;
        break;
      }
    }
  }
  if (!needsWrite) {
    return { changed: false, count: rows.length };
  }

  await run(db, "DELETE FROM watchers");
  for (const watch of byChatAddr.values()) {
    await run(
      db,
      `INSERT INTO watchers (chatId, address, nickname, p_address, cross_chain_alerts)
       VALUES (?, ?, ?, ?, ?)`,
      [
        watch.chatId,
        watch.address,
        watch.nickname,
        watch.p_address || null,
        watch.cross_chain_alerts == null ? 1 : watch.cross_chain_alerts,
      ]
    );
  }
  return { changed: true, count: byChatAddr.size };
}

function ethersIsAddress(address) {
  return /^0x[0-9a-f]{40}$/i.test(String(address || ""));
}

function maybeCopyLocalDb(dbPath) {
  if (dbPath !== CLOUD_DB_PATH) {
    return;
  }
  const localDbPath = path.resolve(process.cwd(), "watchers.db");
  if (!fs.existsSync(dbPath) && fs.existsSync(localDbPath)) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    fs.copyFileSync(localDbPath, dbPath);
  }
}

function alertCurrencyStateKey(chatId) {
  return `alert_currency:${String(chatId).trim()}`;
}

function createApi(db) {
  async function getState(key) {
    const row = await get(db, "SELECT value FROM bot_state WHERE key = ?", [key]);
    return row ? row.value : null;
  }

  async function setState(key, value) {
    await run(
      db,
      `INSERT INTO bot_state (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      [key, String(value)]
    );
  }

  async function clearState(key) {
    await run(db, "DELETE FROM bot_state WHERE key = ?", [key]);
  }

  async function addCounter(key, delta) {
    const current = Number((await getState(key)) || 0);
    const next = current + delta;
    await setState(key, next);
    return next;
  }

  async function bumpCounter(name, by = 1) {
    await addCounter(`report_${name}`, by);
    await addCounter(`lifetime_${name}`, by);
  }

  return {
    db,

    async addWatch(chatId, address, nickname = null) {
      const normalized = String(address).toLowerCase();
      const result = await run(
        db,
        `INSERT OR IGNORE INTO watchers (chatId, address, nickname, cross_chain_alerts)
         VALUES (?, ?, ?, 1)`,
        [String(chatId).trim(), normalized, nickname]
      );
      if (result.changes === 0 && nickname) {
        await run(
          db,
          `UPDATE watchers SET nickname = ?
           WHERE chatId = ? AND address = ? AND (nickname IS NULL OR nickname = '')`,
          [nickname, String(chatId).trim(), normalized]
        );
      }
      return { added: result.changes === 1 };
    },

    async removeWatch(chatId, address) {
      const normalized = String(address).toLowerCase();
      const id = String(chatId).trim();
      await clearCrossChainStateForChat(db, id, normalized);
      const result = await run(
        db,
        "DELETE FROM watchers WHERE chatId = ? AND lower(address) = ?",
        [id, normalized]
      );
      return { removed: result.changes > 0 };
    },

    async clearChatData(chatId) {
      const id = String(chatId).trim();
      const watches = await run(db, "DELETE FROM watchers WHERE trim(chatId) = ?", [id]);
      const notifications = await run(
        db,
        "DELETE FROM notified_transactions WHERE trim(chatId) = ?",
        [id]
      );
      await clearCrossChainStateForChat(db, id);
      await clearState(alertCurrencyStateKey(id));
      return {
        watchesRemoved: watches.changes,
        notificationsRemoved: notifications.changes,
      };
    },

    async getAlertCurrency(chatId) {
      const raw = await getState(alertCurrencyStateKey(chatId));
      return normalizeCurrency(raw) || DEFAULT_CURRENCY;
    },

    async setAlertCurrency(chatId, currencyCode) {
      const normalized = normalizeCurrency(currencyCode);
      if (!normalized) {
        return { ok: false, reason: "unsupported" };
      }
      await setState(alertCurrencyStateKey(chatId), normalized);
      return { ok: true, currency: normalized };
    },

    async clearCrossChainStateForWatch(chatId, address) {
      const id = String(chatId).trim();
      const addr = String(address).toLowerCase();
      await clearCrossChainStateForChat(db, id, addr);
    },

    async pruneSentNotificationsBefore(cutoffMs) {
      const cutoff = Number(cutoffMs);
      if (!Number.isFinite(cutoff)) {
        return { removed: 0 };
      }
      const result = await run(
        db,
        "DELETE FROM notified_transactions WHERE sent = 1 AND notifiedAt < ?",
        [cutoff]
      );
      return { removed: result.changes };
    },

    async listWatches(chatId) {
      const id = String(chatId).trim();
      return all(
        db,
        `SELECT address, nickname, p_address, cross_chain_alerts
         FROM watchers WHERE trim(chatId) = ? ORDER BY rowid`,
        [id]
      );
    },

    async distinctWatchChatIds() {
      const rows = await all(db, "SELECT DISTINCT trim(chatId) AS chatId FROM watchers");
      return rows.map((row) => String(row.chatId));
    },

    async countWatches(chatId) {
      const row = await get(
        db,
        "SELECT COUNT(*) AS n FROM watchers WHERE chatId = ?",
        [String(chatId)]
      );
      return Number(row?.n || 0);
    },

    async getAllWatches() {
      return all(
        db,
        `SELECT chatId, address, nickname, p_address, cross_chain_alerts
         FROM watchers ORDER BY rowid`
      );
    },

    async getCrossChainWatches() {
      return all(
        db,
        `SELECT chatId, address, nickname, p_address, cross_chain_alerts
         FROM watchers WHERE cross_chain_alerts != 0 ORDER BY rowid`
      );
    },

    async setWatchPAddress(chatId, address, pAddress) {
      const result = await run(
        db,
        "UPDATE watchers SET p_address = ? WHERE trim(chatId) = ? AND lower(address) = ?",
        [pAddress, String(chatId).trim(), String(address).toLowerCase()]
      );
      return result.changes === 1;
    },

    async setCrossChainAlerts(chatId, address, enabled) {
      const flag = enabled ? 1 : 0;
      const result = await run(
        db,
        `UPDATE watchers SET cross_chain_alerts = ? WHERE trim(chatId) = ? AND lower(address) = ?`,
        [flag, String(chatId).trim(), String(address).toLowerCase()]
      );
      return result.changes === 1;
    },

    /**
     * Reserve a notification. Already-sent rows return false.
     * An unsent claim is reclaimed so a failed send can be retried.
     */
    async claimNotification(chatId, txHash, watchAddress = "") {
      const chat = String(chatId);
      const hash = String(txHash).toLowerCase();
      const watch = String(watchAddress || "").toLowerCase();
      const existing = await get(
        db,
        "SELECT sent FROM notified_transactions WHERE chatId = ? AND txHash = ? AND watchAddress = ?",
        [chat, hash, watch]
      );
      if (existing && Number(existing.sent) === 1) {
        return false;
      }
      if (existing) {
        await run(
          db,
          "UPDATE notified_transactions SET notifiedAt = ? WHERE chatId = ? AND txHash = ? AND watchAddress = ?",
          [Date.now(), chat, hash, watch]
        );
        return true;
      }
      try {
        const result = await run(
          db,
          "INSERT INTO notified_transactions (chatId, txHash, watchAddress, notifiedAt, sent) VALUES (?, ?, ?, ?, 0)",
          [chat, hash, watch, Date.now()]
        );
        return result.changes === 1;
      } catch (err) {
        if (/UNIQUE/i.test(err.message || "")) {
          return false;
        }
        throw err;
      }
    },

    async abandonUnsentNotification(chatId, txHash, watchAddress = "") {
      const result = await run(
        db,
        "DELETE FROM notified_transactions WHERE chatId = ? AND txHash = ? AND watchAddress = ? AND sent = 0",
        [String(chatId), String(txHash).toLowerCase(), String(watchAddress || "").toLowerCase()]
      );
      return result.changes > 0;
    },

    async markNotificationSent(chatId, txHash, watchAddress = "") {
      const result = await run(
        db,
        "UPDATE notified_transactions SET sent = 1, notifiedAt = ? WHERE chatId = ? AND txHash = ? AND watchAddress = ?",
        [
          Date.now(),
          String(chatId),
          String(txHash).toLowerCase(),
          String(watchAddress || "").toLowerCase(),
        ]
      );
      if (result.changes === 1) {
        await bumpCounter("alerts", 1);
        await setState("last_alert_at", Date.now());
      }
      return result.changes === 1;
    },

    async getLastProcessedBlock() {
      const value = await getState("last_processed_block");
      if (value == null || value === "") {
        return null;
      }
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : null;
    },

    async setLastProcessedBlock(blockNumber) {
      await setState("last_processed_block", blockNumber);
    },

    async noteBlockLag(lag) {
      const current = Number((await getState("report_max_lag")) || 0);
      if (lag > current) {
        await setState("report_max_lag", lag);
      }
      const lifetime = Number((await getState("lifetime_max_lag")) || 0);
      if (lag > lifetime) {
        await setState("lifetime_max_lag", lag);
      }
    },

    getState,
    setState,
    clearState,
    bumpCounter,

    async getReportStats() {
      async function num(key) {
        return Number((await getState(key)) || 0);
      }
      return {
        alerts: await num("report_alerts"),
        errors: await num("report_errors"),
        rpcFailures: await num("report_rpc_failures"),
        rpcFallbacks: await num("report_rpc_fallbacks"),
        restarts: await num("report_restarts"),
        maxLag: await num("report_max_lag"),
        lastAlertAt: await getState("last_alert_at"),
      };
    },

    async resetReportStats() {
      for (const key of [
        "report_alerts",
        "report_errors",
        "report_rpc_failures",
        "report_rpc_fallbacks",
        "report_restarts",
        "report_max_lag",
      ]) {
        await setState(key, 0);
      }
    },

    async tryAcquireLock(owner, staleMs = LOCK_STALE_MS, now = Date.now()) {
      await run(db, "BEGIN IMMEDIATE");
      try {
        const row = await get(
          db,
          "SELECT owner, heartbeat FROM instance_lock WHERE id = 1"
        );
        const fresh =
          row &&
          row.owner !== owner &&
          now - Number(row.heartbeat) < staleMs;
        if (fresh) {
          await run(db, "ROLLBACK");
          return {
            acquired: false,
            holder: row.owner,
            heartbeat: Number(row.heartbeat),
          };
        }
        if (!row) {
          await run(
            db,
            "INSERT INTO instance_lock (id, owner, heartbeat) VALUES (1, ?, ?)",
            [owner, now]
          );
        } else {
          await run(
            db,
            "UPDATE instance_lock SET owner = ?, heartbeat = ? WHERE id = 1",
            [owner, now]
          );
        }
        await run(db, "COMMIT");
        return { acquired: true };
      } catch (err) {
        try {
          await run(db, "ROLLBACK");
        } catch {
          /* already closed */
        }
        throw err;
      }
    },

    async waitForLock(owner, options = {}) {
      const waitMs = options.waitMs ?? 45_000;
      const staleMs = options.staleMs ?? LOCK_STALE_MS;
      const sleepFn = options.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
      const deadline = Date.now() + waitMs;
      for (;;) {
        const result = await this.tryAcquireLock(owner, staleMs);
        if (result.acquired) {
          return result;
        }
        if (Date.now() >= deadline) {
          const err = new Error(
            "Another bot instance holds the database lock. Refusing to poll."
          );
          err.code = "INSTANCE_LOCK";
          err.holder = result.holder;
          throw err;
        }
        await sleepFn(options.pollMs ?? 1000);
      }
    },

    async refreshLock(owner, now = Date.now()) {
      const result = await run(
        db,
        "UPDATE instance_lock SET heartbeat = ? WHERE id = 1 AND owner = ?",
        [now, owner]
      );
      return result.changes === 1;
    },

    async releaseLock(owner) {
      const result = await run(
        db,
        "DELETE FROM instance_lock WHERE id = 1 AND owner = ?",
        [owner]
      );
      return result.changes === 1;
    },

    async close() {
      await new Promise((resolve, reject) => {
        db.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}

async function openStore(filename = resolveDbPath()) {
  if (filename !== ":memory:") {
    maybeCopyLocalDb(filename);
    fs.mkdirSync(path.dirname(path.resolve(filename)), { recursive: true });
  }

  const db = await new Promise((resolve, reject) => {
    const opened = new sqlite3.Database(filename, (err) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(opened);
    });
  });

  if (typeof db.configure === "function") {
    db.configure("busyTimeout", 5000);
  }

  await migrate(db);
  log.info("sqlite database opened", { path: filename });
  return createApi(db);
}

let defaultStore = null;

function setDefaultStore(store) {
  defaultStore = store;
}

function getDefaultStore() {
  if (!defaultStore) {
    throw new Error("Database has not been opened.");
  }
  return defaultStore;
}

module.exports = {
  CLOUD_DB_PATH,
  LOCK_STALE_MS,
  resolveDbPath,
  openStore,
  setDefaultStore,
  getDefaultStore,
  createApi,
  normalizeWatchersTable,
};
