const fs = require("fs");
const path = require("path");
const sqlite3 = require("sqlite3").verbose();
const log = require("./log");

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

  await normalizeWatchersTable(db);
}

function pickPreferredWatch(existing, candidate) {
  if (!existing) {
    return candidate;
  }
  if (!existing.nickname && candidate.nickname) {
    return { ...existing, nickname: candidate.nickname };
  }
  return existing;
}

/**
 * Lowercase addresses, string chatIds, and dedupe (chatId, address) rows.
 */
async function normalizeWatchersTable(db) {
  const rows = await all(
    db,
    "SELECT rowid, chatId, address, nickname FROM watchers ORDER BY rowid"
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
    const candidate = { chatId, address, nickname: row.nickname || null };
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
      "INSERT INTO watchers (chatId, address, nickname) VALUES (?, ?, ?)",
      [watch.chatId, watch.address, watch.nickname]
    );
  }
  return { changed: true, count: byChatAddr.size };
}

function ethersIsAddress(address) {
  return /^0x[0-9a-f]{40}$/i.test(String(address || ""));
}

/**
 * Move every watch row into one chat, keeping one row per address (best nickname).
 */
async function mergeAllWatchesIntoChat(db, targetChatId) {
  const target = String(targetChatId).trim();
  const rows = await all(
    db,
    "SELECT chatId, address, nickname FROM watchers ORDER BY rowid"
  );
  const byAddress = new Map();
  for (const row of rows) {
    const address = String(row.address).toLowerCase();
    if (!ethersIsAddress(address)) {
      continue;
    }
    const candidate = { address, nickname: row.nickname || null };
    byAddress.set(address, pickPreferredWatch(byAddress.get(address), candidate));
  }
  await run(db, "DELETE FROM watchers");
  for (const watch of byAddress.values()) {
    await run(
      db,
      "INSERT INTO watchers (chatId, address, nickname) VALUES (?, ?, ?)",
      [target, watch.address, watch.nickname]
    );
  }
  return { count: byAddress.size, chatId: target };
}

async function maybeConsolidateWatchesToAdmin(api, getState, setState) {
  const { allowConsolidateWatchesToAdmin } = require("./privacy");
  if (!allowConsolidateWatchesToAdmin()) {
    return { skipped: true, reason: "consolidation_disabled" };
  }
  if ((await getState("watches_consolidated_v2")) === "1") {
    return { skipped: true, reason: "already_done" };
  }
  const admin = String(process.env.ADMIN_CHAT_ID || "").trim();
  if (!admin) {
    return { skipped: true, reason: "no_admin" };
  }
  const distinct = await api.distinctWatchChatIds();
  if (distinct.length <= 1) {
    await setState("watches_consolidated_v2", "1");
    return { skipped: true, reason: "single_chat" };
  }
  const result = await api.mergeAllWatchesIntoChat(admin);
  await setState("watches_consolidated_v2", "1");
  log.info("consolidated watches onto admin chat", result);
  return { merged: true, ...result };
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
        "INSERT OR IGNORE INTO watchers (chatId, address, nickname) VALUES (?, ?, ?)",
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
      const result = await run(
        db,
        "DELETE FROM watchers WHERE chatId = ? AND lower(address) = ?",
        [String(chatId).trim(), normalized]
      );
      return { removed: result.changes > 0 };
    },

    async listWatches(chatId) {
      const id = String(chatId).trim();
      return all(
        db,
        "SELECT address, nickname FROM watchers WHERE trim(chatId) = ? ORDER BY rowid",
        [id]
      );
    },

    async distinctWatchChatIds() {
      const rows = await all(db, "SELECT DISTINCT trim(chatId) AS chatId FROM watchers");
      return rows.map((row) => String(row.chatId));
    },

    async mergeAllWatchesIntoChat(targetChatId) {
      return mergeAllWatchesIntoChat(db, targetChatId);
    },

    async consolidateWatchesToAdminIfNeeded() {
      return maybeConsolidateWatchesToAdmin(this, getState, setState);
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
        "SELECT chatId, address, nickname FROM watchers ORDER BY rowid"
      );
    },

    /**
     * Reserve a notification. Already-sent rows return false.
     * An unsent claim is reclaimed so a failed send can be retried.
     */
    async claimNotification(chatId, txHash) {
      const chat = String(chatId);
      const hash = String(txHash).toLowerCase();
      const existing = await get(
        db,
        "SELECT sent FROM notified_transactions WHERE chatId = ? AND txHash = ?",
        [chat, hash]
      );
      if (existing && Number(existing.sent) === 1) {
        return false;
      }
      if (existing) {
        await run(
          db,
          "UPDATE notified_transactions SET notifiedAt = ? WHERE chatId = ? AND txHash = ?",
          [Date.now(), chat, hash]
        );
        return true;
      }
      try {
        const result = await run(
          db,
          "INSERT INTO notified_transactions (chatId, txHash, notifiedAt, sent) VALUES (?, ?, ?, 0)",
          [chat, hash, Date.now()]
        );
        return result.changes === 1;
      } catch (err) {
        if (/UNIQUE/i.test(err.message || "")) {
          return false;
        }
        throw err;
      }
    },

    async abandonUnsentNotification(chatId, txHash) {
      const result = await run(
        db,
        "DELETE FROM notified_transactions WHERE chatId = ? AND txHash = ? AND sent = 0",
        [String(chatId), String(txHash).toLowerCase()]
      );
      return result.changes > 0;
    },

    async markNotificationSent(chatId, txHash) {
      const result = await run(
        db,
        "UPDATE notified_transactions SET sent = 1, notifiedAt = ? WHERE chatId = ? AND txHash = ?",
        [Date.now(), String(chatId), String(txHash).toLowerCase()]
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
  const api = createApi(db);
  try {
    await api.consolidateWatchesToAdminIfNeeded();
  } catch (err) {
    log.error("watch consolidation failed", { error: err.message });
  }
  return api;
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
  mergeAllWatchesIntoChat,
};
