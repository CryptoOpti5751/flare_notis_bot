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
const {
  mergeStakeIntoBalanceSnap,
  parseStakeSnapshot,
  diffStakeEvents,
  stakeNotificationId,
} = require("./stakeDiff");
const { formatStakeAlert, formatValidatorRewardAlert } = require("./stakeMessages");
const {
  rewardsDisabled,
  rewardSnapshotKey,
  diffValidatorRewardAlert,
  rewardNotificationId,
} = require("./stakingRewards");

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

async function deliverStakeStyleAlert({ store, bot, watch, txHash, text }) {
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
    log.error("stake/cross-chain alert failed", {
      chatId: String(watch.chatId),
      txHash,
      error: err.message,
    });
  }
}

async function pollValidatorRewardsForWatch({ bot, store, watch, network }) {
  if (rewardsDisabled()) {
    return;
  }
  try {
    const claimable = await network.getClaimableStakingReward(watch.address);
    const stateKey = rewardSnapshotKey(watch.chatId, watch.address);
    const prev = await store.getState(stateKey);
    const { shouldAlert, claimableWei, bucket } = diffValidatorRewardAlert(prev, claimable);
    if (shouldAlert) {
      const txHash = rewardNotificationId(watch.chatId, watch.address, bucket);
      const text = formatValidatorRewardAlert({ watch, claimableWei });
      await deliverStakeStyleAlert({ store, bot, watch, txHash, text });
    }
    await store.setState(stateKey, String(claimable));
  } catch (err) {
    log.warn("validator staking reward poll failed", {
      chatId: String(watch.chatId),
      error: err.message,
    });
  }
}

async function pollWatch({ bot, store, watch, network }) {
  await pollValidatorRewardsForWatch({ bot, store, watch, network });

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

  let stakes = [];
  try {
    stakes = await network.getStakesOnP(pAddress);
  } catch (err) {
    log.warn("p-chain stakes fetch failed", {
      chatId: String(watch.chatId),
      error: err.message,
    });
  }

  const snapKey = crossChainSnapshotKey(watch.chatId, watch.address);
  const rawPrev = await store.getState(snapKey);
  const prev =
    parseStakeSnapshot(rawPrev) || parseSnapshot(rawPrev);

  const balanceSnap = snapshotFromBalance(balance);
  let next = mergeStakeIntoBalanceSnap(balanceSnap, stakes, {
    unlockedAt: prev?.unlockedAt ?? null,
    s6NotifiedAt: prev?.s6NotifiedAt ?? null,
  });

  const crossEvents = diffCrossChainEvents(prev, next, {
    alertExistingStuck: alertExistingStuck(),
  });

  for (const event of crossEvents) {
    const txHash = notificationId({
      type: event.type,
      chatId: watch.chatId,
      address: watch.address,
      amountWei: event.amountWei,
      lane: event.lane,
      stuckWei: event.stuckWei,
    });
    const text = formatCrossChainAlert({ event, watch, pAddress });
    await deliverStakeStyleAlert({ store, bot, watch, txHash, text });
  }

  const nowMs = Date.now();
  const { events: stakeEvents, unlockedAt } = diffStakeEvents(prev, next, { nowMs });
  if (unlockedAt != null) {
    next = { ...next, unlockedAt };
  }

  for (const event of stakeEvents) {
    const txHash = stakeNotificationId({
      type: event.type,
      chatId: watch.chatId,
      address: watch.address,
      txId: event.txId,
      amountWei: event.amountWei,
      unlockedAt: event.unlockedAt,
    });
    const text = formatStakeAlert({ event, watch, pAddress });
    await deliverStakeStyleAlert({ store, bot, watch, txHash, text });
    if (event.type === "S6") {
      next = { ...next, s6NotifiedAt: nowMs };
    }
  }

  await store.setState(snapKey, JSON.stringify(next));
  return { events: crossEvents.length + stakeEvents.length };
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
  pollValidatorRewardsForWatch,
};