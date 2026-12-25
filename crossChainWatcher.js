const log = require("./log");
const { sleep, isDryRun } = require("./util");
const { truthyEnv } = require("./privacy");
const { deliverAlert } = require("./notify");
const { getFlareNetwork, derivePAddress, normalizeStoredPAddress } = require("./flareNetwork");
const {
  snapshotFromBalance,
  parseSnapshot,
  diffCrossChainEvents,
  notificationId,
} = require("./crossChainDiff");
const { formatCrossChainAlert } = require("./crossChainMessages");

const runtime = {
  startedAt: null,
  lastPollAt: null,
  lastError: null,
  watchesPolled: 0,
};

function crossChainSnapshotKey(chatId, address) {
  return `cross:${String(chatId).trim()}:${String(address).toLowerCase()}:snap`;
}

function crossChainDisabled(env = process.env) {
  return truthyEnv("CROSS_CHAIN_DISABLED", env);
}

function pollIntervalMs(env = process.env) {
  const parsed = Number(env.CROSS_CHAIN_POLL_INTERVAL_MS || 60_000);
  if (!Number.isFinite(parsed) || parsed < 5000) {
    return 60_000;
  }
  return parsed;
}

function alertExistingStuck(env = process.env) {
  const raw = env.CROSS_CHAIN_ALERT_EXISTING_STUCK;
  if (raw == null || raw === "") {
    return true;
  }
  return truthyEnv("CROSS_CHAIN_ALERT_EXISTING_STUCK", env);
}

async function ensurePAddress(store, watch) {
  if (watch.p_address) {
    try {
      return normalizeStoredPAddress(watch.p_address);
    } catch (err) {
      log.warn("stored p_address invalid", {
        chatId: String(watch.chatId),
        error: err.message,
      });
    }
  }
  let derived = null;
  try {
    derived = await derivePAddress(watch.address);
  } catch (err) {
    log.warn("p-address derive failed", {
      chatId: String(watch.chatId),
      error: err.message,
    });
    return null;
  }
  if (!derived) {
    return null;
  }
  await store.setWatchPAddress(watch.chatId, watch.address, derived);
  return derived;
}

async function pollWatch({ bot, store, watch, network }) {
  const pAddress = await ensurePAddress(store, watch);
  if (!pAddress) {
    return { skipped: "no_p_address" };
  }

  let balance;
  try {
    balance = await network.getBalance(watch.address, pAddress);
  } catch (err) {
    log.warn("cross-chain balance failed", {
      chatId: String(watch.chatId),
      error: err.message,
    });
    return { skipped: "balance_error" };
  }

  const next = snapshotFromBalance(balance);
  const snapKey = crossChainSnapshotKey(watch.chatId, watch.address);
  const prev = parseSnapshot(await store.getState(snapKey));
  const events = diffCrossChainEvents(prev, next, {
    alertExistingStuck: alertExistingStuck(),
  });

  for (const event of events) {
    const txHash = notificationId({
      type: event.type,
      chatId: watch.chatId,
      address: watch.address,
      amountWei: event.amountWei,
      lane: event.lane,
      stuckWei: event.stuckWei,
    });
    const text = formatCrossChainAlert({ event, watch, pAddress });
    try {
      await deliverAlert({
        store,
        chatId: watch.chatId,
        txHash,
        text,
        dryRun: isDryRun(),
        send: (id, body) => bot.sendMessage(id, body),
      });
    } catch (err) {
      log.error("cross-chain alert failed", {
        chatId: String(watch.chatId),
        type: event.type,
        error: err.message,
      });
    }
  }

  await store.setState(snapKey, JSON.stringify(next));
  return { events: events.length };
}

async function pollOnce({ bot, store }) {
  if (!process.env.FLARE_RPC_URL || crossChainDisabled()) {
    return;
  }
  const watches = await store.getCrossChainWatches();
  if (!watches.length) {
    runtime.watchesPolled = 0;
    return;
  }
  const network = getFlareNetwork();
  runtime.lastPollAt = Date.now();
  runtime.watchesPolled = watches.length;
  for (const watch of watches) {
    await pollWatch({ bot, store, watch, network });
  }
}

function startCrossChainWatcher({ bot, store }) {
  if (crossChainDisabled()) {
    log.info("cross-chain watcher disabled (CROSS_CHAIN_DISABLED)");
    return () => {};
  }
  if (!process.env.FLARE_RPC_URL) {
    log.info("cross-chain watcher skipped (FLARE_RPC_URL not set)");
    return () => {};
  }

  runtime.startedAt = Date.now();
  const interval = pollIntervalMs();
  let timer = null;
  let stopped = false;

  async function loop() {
    while (!stopped) {
      try {
        await pollOnce({ bot, store });
        runtime.lastError = null;
      } catch (err) {
        runtime.lastError = err.message;
        log.error("cross-chain poll failed", { error: err.message });
      }
      if (stopped) {
        break;
      }
      await sleep(interval);
    }
  }

  loop().catch((err) => {
    log.error("cross-chain watcher exited", { error: err.message });
  });

  return () => {
    stopped = true;
    if (timer) {
      clearTimeout(timer);
    }
  };
}

function getCrossChainRuntime() {
  return { ...runtime };
}

module.exports = {
  startCrossChainWatcher,
  getCrossChainRuntime,
  pollOnce,
  crossChainDisabled,
  crossChainSnapshotKey,
};