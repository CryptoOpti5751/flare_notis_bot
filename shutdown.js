const log = require("./log");
const { sleep } = require("./util");
const { markShuttingDown } = require("./httpHealth");

async function shutdown(signal, hooks) {
  if (hooks.started && hooks.started()) {
    return;
  }
  if (hooks.markStarted) {
    hooks.markStarted();
  }
  markShuttingDown();
  log.info("shutting down", { signal });
  const grace = hooks.graceMs ?? Number(process.env.SHUTDOWN_GRACE_MS || 20_000);
  try {
    await hooks.stopPolling?.();
  } catch (err) {
    log.error("stop polling failed", { error: err.message });
  }
  try {
    await hooks.stopWatcher?.();
  } catch (err) {
    log.error("stop watcher failed", { error: err.message });
  }
  const deadline = Date.now() + grace;
  while (hooks.pollInProgress?.() && Date.now() < deadline) {
    await (hooks.sleep || sleep)(100);
  }
  try {
    await hooks.clearTimers?.();
  } catch (err) {
    log.error("timer cleanup failed", { error: err.message });
  }
  try {
    await hooks.releaseLock?.();
  } catch (err) {
    log.error("lock release failed", { error: err.message });
  }
  try {
    await hooks.closeServer?.();
  } catch (err) {
    log.error("health server close failed", { error: err.message });
  }
  try {
    await hooks.closeDb?.();
  } catch (err) {
    log.error("database close failed", { error: err.message });
  }
  const exit = hooks.exit || ((code) => process.exit(code));
  exit(0);
}

function installSignalHandlers(hooks) {
  let started = false;
  const wrapped = {
    ...hooks,
    started: () => started,
    markStarted: () => {
      started = true;
    },
  };
  process.on("SIGTERM", () => {
    shutdown("SIGTERM", wrapped);
  });
  process.on("SIGINT", () => {
    shutdown("SIGINT", wrapped);
  });
  return wrapped;
}

module.exports = {
  shutdown,
  installSignalHandlers,
};
