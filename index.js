require("dotenv").config();
const os = require("os");
const crypto = require("crypto");
const log = require("./log");

process.on("unhandledRejection", (err) => {
  log.error("unhandledRejection", { error: err?.message || String(err) });
});

process.on("uncaughtException", (err) => {
  log.error("uncaughtException", { error: err?.message || String(err) });
  process.exit(1);
});

async function main() {
  const { openStore, resolveDbPath, setDefaultStore } = require("./db");
  const dbPath = resolveDbPath();
  const store = await openStore(dbPath);
  setDefaultStore(store);
  const startupWatches = await store.getAllWatches();
  log.info("startup watch summary", {
    watchCount: startupWatches.length,
    distinctChats: new Set(startupWatches.map((w) => String(w.chatId))).size,
  });
  const { maybePruneOldNotifications } = require("./retention");
  maybePruneOldNotifications(store).catch((err) => {
    log.error("notification retention prune failed", { error: err.message });
  });

  let server = null;
  if (process.env.PORT) {
    const { startHealthServer } = require("./httpHealth");
    server = startHealthServer(Number(process.env.PORT));
    log.info("health server listening", { port: Number(process.env.PORT) });
  }

  const owner = `${os.hostname()}-${process.pid}-${crypto.randomBytes(4).toString("hex")}`;
  const waitMs = Number(process.env.STARTUP_LOCK_WAIT_MS || 45_000);
  try {
    await store.waitForLock(owner, { waitMs });
  } catch (err) {
    log.error("could not acquire instance lock", { error: err.message });
    process.exit(1);
  }
  log.info("instance lock acquired", { owner });

  const refresh = setInterval(() => {
    store.refreshLock(owner).catch((err) => {
      log.error("lock refresh failed", { error: err.message });
    });
  }, 10_000);
  refresh.unref?.();

  let bot = null;
  const watcher = require("./flareWatcher");
  let stopHeartbeat = () => {};
  let stopReport = () => {};
  let stopCrossChain = () => {};
  require("./shutdown").installSignalHandlers({
    stopPolling: () => (bot ? bot.stopPolling() : Promise.resolve()),
    stopWatcher: () => watcher.stopWatcher(),
    pollInProgress: () => watcher.isPollInProgress(),
    clearTimers: () => {
      clearInterval(refresh);
      stopHeartbeat();
      stopReport();
      stopCrossChain();
    },
    releaseLock: () => store.releaseLock(owner),
    closeServer: () =>
      server
        ? new Promise((resolve) => server.close(() => resolve()))
        : Promise.resolve(),
    closeDb: () => store.close(),
    graceMs: Number(process.env.SHUTDOWN_GRACE_MS || 20_000),
  });

  await store.bumpCounter("restarts", 1);

  const { verifyCChainRpcAtStartup } = require("./chain");
  await verifyCChainRpcAtStartup();

  const { createBot } = require("./bot");
  bot = createBot();
  bot.on("polling_error", (err) => {
    log.error("telegram polling error", {
      error: err?.message,
      code: err?.code || null,
    });
    if (String(err?.message || "").includes("409")) {
      log.error("telegram 409 conflict: another getUpdates poller is using this token");
    }
  });

  require("./commands").registerCommands(bot, { store });
  await bot.startPolling();
  log.info("telegram polling started");

  watcher.startWatcher({ bot, store });
  stopCrossChain = require("./crossChainWatcher").startCrossChainWatcher({ bot, store });

  stopHeartbeat = require("./heartbeat").startHeartbeat();
  stopReport = require("./report").startWeeklyReport({ bot, store });
}

main().catch((err) => {
  log.error("startup failed", { error: err?.message || String(err) });
  process.exit(1);
});
