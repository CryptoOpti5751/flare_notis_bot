const { ethers } = require("ethers");
const log = require("./log");
const { rpcCall, getRpcStatus } = require("./chain");
const { getTokenMeta } = require("./txParse");
const { describeTransaction } = require("./txDescribe");
const { augmentTokenTransfersWithFlareRewards } = require("./flareSystemRewards");
const { enrichFtsoClaimActivity } = require("./ftsoProviders");
const {
  fetchTransferLogs,
  alertsForBlock,
  uniqueAddresses,
  hydrateBlockTransactions,
} = require("./scan");
const { fetchInternalTransfers } = require("./blockscout");
const {
  formatAlertMessage,
  deliverAlert,
  isFatalTelegramChatError,
} = require("./notify");
const {
  MERGED_ALERT_DEDUPE_KEY,
  INTERNAL_TRANSFER_SUMMARY,
  collapseInternalTransferAlerts,
} = require("./internalTransferAlerts");
const getPrice = require("./price");
const { notifyAdmin, clearAdminCondition } = require("./adminAlert");
const { isDryRun } = require("./util");

let pollInProgress = false;
let stopped = false;
let timer = null;
let rpcDownSince = null;
let rpcDownAlerted = false;
let syncedRpcFailures = 0;
let syncedRpcFallbacks = 0;
const startedAt = Date.now();

function catchupCap() {
  const parsed = Number(process.env.MAX_BLOCKS_PER_POLL || 100);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return 100;
  }
  return Math.floor(parsed);
}

function pollIntervalMs() {
  const parsed = Number(process.env.POLL_INTERVAL_MS || 30_000);
  if (!Number.isFinite(parsed) || parsed < 500) {
    return 30_000;
  }
  return Math.floor(parsed);
}

/**
 * Delay before the next chain poll. When the cursor is behind head, poll again soon
 * instead of waiting the full POLL_INTERVAL_MS (which can add minutes of alert delay).
 */
function pollDelayMs(pollResult) {
  const normal = pollIntervalMs();
  if (!pollResult || pollResult.skipped) {
    return normal;
  }
  const catchupEnv = Number(process.env.POLL_CATCHUP_INTERVAL_MS);
  const catchup =
    Number.isFinite(catchupEnv) && catchupEnv >= 0
      ? Math.floor(catchupEnv)
      : Math.min(normal, 2_000);
  const lag = Number(pollResult.lag ?? 0);
  if (pollResult.capped || lag > 0) {
    return catchup;
  }
  return normal;
}

function computeScanRange(lastProcessed, head, cap = catchupCap()) {
  if (head == null || !Number.isFinite(head)) {
    return { from: 0, to: -1, empty: true, capped: false };
  }
  if (lastProcessed == null) {
    const seed = Math.max(head - 1, -1);
    return {
      from: seed + 1,
      to: head,
      empty: seed + 1 > head,
      capped: false,
      seed,
    };
  }
  const from = lastProcessed + 1;
  if (from > head) {
    return { from, to: head, empty: true, capped: false };
  }
  const to = Math.min(head, from + cap - 1);
  return { from, to, empty: false, capped: to < head };
}

function isPollInProgress() {
  return pollInProgress;
}

function getWatcherRuntime() {
  return { startedAt, pollInProgress, stopped };
}

async function syncRpcCounters(store) {
  const status = getRpcStatus();
  const failureDelta = status.rpcFailures - syncedRpcFailures;
  const fallbackDelta = status.rpcFallbacks - syncedRpcFallbacks;
  if (failureDelta > 0) {
    await store.bumpCounter("rpc_failures", failureDelta);
  }
  if (fallbackDelta > 0) {
    await store.bumpCounter("rpc_fallbacks", fallbackDelta);
  }
  syncedRpcFailures = status.rpcFailures;
  syncedRpcFallbacks = status.rpcFallbacks;
}

async function enrichAlert(alert, deps) {
  const provider = deps.provider;
  const receipt =
    deps.receipts?.get(alert.txHash) ||
    (await deps.rpcCall((next) => next.getTransactionReceipt(alert.txHash)));
  if (!receipt) {
    throw new Error(`Receipt not available for ${alert.txHash}`);
  }
  let tx = alert.tx;
  if (!tx) {
    const fetched = await deps.rpcCall((next) => next.getTransaction(alert.txHash));
    if (!fetched) {
      throw new Error(`Transaction not available for ${alert.txHash}`);
    }
    tx = {
      hash: String(fetched.hash).toLowerCase(),
      from: fetched.from?.toLowerCase() || null,
      to: fetched.to?.toLowerCase() || null,
      value: typeof fetched.value === "bigint" ? fetched.value : BigInt(fetched.value || 0),
      data: fetched.data || "0x",
    };
  }

  const metaFn = deps.getTokenMeta || getTokenMeta;
  const tokenTransfers = [];
  for (const transfer of alert.transfers) {
    if (transfer.kind === "erc20") {
      const meta = transfer.symbol
        ? { symbol: transfer.symbol, decimals: transfer.decimals }
        : await deps.rpcCall((next) => metaFn(transfer.contract, next));
      const decimals = Number(meta.decimals);
      tokenTransfers.push({
        symbol: meta.symbol,
        amount:
          transfer.amount ||
          ethers.formatUnits(transfer.value, Number.isFinite(decimals) ? decimals : 18),
        from: transfer.from,
        to: transfer.to,
        contract: transfer.contract,
      });
    } else {
      tokenTransfers.push({
        symbol: "FLR",
        amount: transfer.amount,
        from: transfer.from,
        to: transfer.to,
      });
    }
  }

  const transfersWithRewards = augmentTokenTransfersWithFlareRewards(
    receipt,
    alert.watch.address,
    tokenTransfers
  );

  let activity = describeTransaction({
    tx: { ...tx, hash: tx.hash },
    receipt,
    watchAddress: alert.watch.address,
    tokenTransfers: transfersWithRewards,
  });
  if (alert.internalMerge) {
    activity = {
      ...activity,
      category: "internal_wallet_transfer",
      summary: INTERNAL_TRANSFER_SUMMARY,
    };
  }
  activity = await enrichFtsoClaimActivity(activity, { provider });

  const store = deps.store;
  const currency =
    deps.alertCurrency ||
    (store && (await store.getAlertCurrency(alert.watch.chatId))) ||
    undefined;
  const priceFn = deps.getTokenPriceInfo || getPrice.getTokenPriceInfo;
  const prices = new Map();
  for (let i = 0; i < transfersWithRewards.length; i += 1) {
    const transfer = transfersWithRewards[i];
    const info =
      transfer.symbol === "FLR"
        ? await priceFn(null, true, currency)
        : await priceFn(transfer.contract, false, currency);
    prices.set(transfer, info);
  }

  const flrPriceInfo = await priceFn(null, true, currency);
  const timestamp = alert.timestamp ?? blockTimestamp(deps, alert.blockNumber);
  const allWatches = deps.watches || [];
  const chatWatches = allWatches.filter(
    (w) => String(w.chatId) === String(alert.watch.chatId)
  );
  const text = formatAlertMessage({
    activity,
    tokenTransfers: transfersWithRewards,
    watch: alert.watch,
    tx,
    receipt,
    blockTimestamp: timestamp,
    prices,
    flrPriceInfo,
    currency,
    chatWatches,
    internalWalletTransfer: Boolean(alert.internalMerge),
  });
  return { text, tx };
}

function blockTimestamp(deps, blockNumber) {
  const block = deps.blocks?.get(blockNumber);
  return block?.timestamp ?? Math.floor(Date.now() / 1000);
}

async function processRange(deps) {
  const { from, to, store } = deps;
  const call = deps.rpcCall;
  const watches = deps.watches || (await store.getAllWatches());
  if (!Array.isArray(watches)) {
    throw new Error("Watch list unavailable");
  }
  const addresses = uniqueAddresses(watches.map((watch) => watch.address));
  const logs = addresses.length
    ? await call((provider) => fetchTransferLogs(provider, addresses, from, to))
    : [];
  const loadInternal = deps.fetchInternal || fetchInternalTransfers;
  const internalItems = addresses.length
    ? await loadInternal(addresses, from, to)
    : [];
  const provider = deps.provider || (await call((next) => next));

  let processedTo = from - 1;
  let matched = 0;
  for (let blockNumber = from; blockNumber <= to; blockNumber += 1) {
    if (deps.shouldStop && deps.shouldStop()) {
      break;
    }
    let block = await call((provider) => provider.getBlock(blockNumber, true));
    if (!block) {
      const err = new Error(`Block ${blockNumber} unavailable`);
      err.code = "NULL_BLOCK";
      throw err;
    }
    block = await hydrateBlockTransactions(block, call);
    const blockLogs = logs.filter((entry) => Number(entry.blockNumber) === blockNumber);
    const rawAlerts = alertsForBlock({
      blockNumber,
      block,
      logs: blockLogs,
      internalItems,
      watches,
    });
    const alerts = collapseInternalTransferAlerts(rawAlerts, watches);
    matched += alerts.length;
    for (const alert of alerts) {
      try {
        const enriched = await enrichAlert(
          {
            ...alert,
            timestamp: Number.isFinite(Number(block.timestamp))
              ? Number(block.timestamp)
              : Math.floor(Date.now() / 1000),
          },
          { ...deps, provider, watches }
        );
        await deliverAlert({
          store,
          send: deps.send,
          chatId: alert.watch.chatId,
          txHash: alert.txHash,
          watchAddress: alert.internalMerge
            ? MERGED_ALERT_DEDUPE_KEY
            : alert.watch.address,
          text: enriched.text,
          dryRun: deps.dryRun ?? isDryRun(),
          sleepFn: deps.sleep,
        });
      } catch (err) {
        if (!isFatalTelegramChatError(err)) {
          throw err;
        }
        await store.abandonUnsentNotification(
          alert.watch.chatId,
          alert.txHash,
          alert.internalMerge
            ? MERGED_ALERT_DEDUPE_KEY
            : alert.watch.address
        );
        log.error("alert skipped for unreachable telegram chat", {
          chatId: String(alert.watch.chatId),
          txHash: alert.txHash,
          watch: alert.watch.address,
          error: err.message,
          hint: "User should /watch from a reachable private chat; remove stale watches for blocked chats",
        });
      }
    }
    await store.setLastProcessedBlock(blockNumber);
    processedTo = blockNumber;
  }
  return { from, to, processedTo, matched };
}

async function runPoll(overrides = {}) {
  if (pollInProgress) {
    log.info("skipping poll, previous scan still running");
    return { skipped: true };
  }
  pollInProgress = true;
  const store = overrides.store;
  const call = overrides.rpcCall || rpcCall;
  const bot = overrides.bot || null;
  try {
    const head = await call((provider) => provider.getBlockNumber());
    let last = await store.getLastProcessedBlock();
    const range = computeScanRange(last, head, overrides.cap ?? catchupCap());
    if (last == null && range.seed != null) {
      await store.setLastProcessedBlock(range.seed);
      last = range.seed;
    }
    if (range.empty) {
      rpcDownSince = null;
      if (rpcDownAlerted) {
        rpcDownAlerted = false;
        await clearAdminCondition(bot, "rpc-down", "Flare RPC is responding again.");
      }
      await syncRpcCounters(store);
      const watchCount = (await store.getAllWatches()).length;
      log.info("poll idle", { head, last, watchCount });
      return { ok: true, head, last, empty: true, lag: last == null ? null : Math.max(0, head - last), watchCount };
    }

    const watches = await store.getAllWatches();
    if (!watches.length) {
      log.warn("no watches in database; blocks will advance without alerts");
    }

    const scanResult = await processRange({
      from: range.from,
      to: range.to,
      store,
      rpcCall: call,
      send: overrides.send || ((chatId, text) => bot.sendMessage(chatId, text)),
      fetchInternal: overrides.fetchInternal,
      getTokenPriceInfo: overrides.getTokenPriceInfo,
      getTokenMeta: overrides.getTokenMeta,
      provider: overrides.provider,
      shouldStop: () => stopped || Boolean(overrides.shouldStop && overrides.shouldStop()),
      dryRun: overrides.dryRun,
      sleep: overrides.sleep,
      watches,
    });

    const cursor = await store.getLastProcessedBlock();
    const lag = cursor == null ? head : Math.max(0, head - cursor);
    log.info("poll complete", {
      from: range.from,
      to: range.to,
      head,
      cursor,
      lag,
      capped: range.capped,
      matched: scanResult.matched,
      watchCount: watches.length,
    });
    await store.noteBlockLag(lag);
    const { maybePruneOldNotifications } = require("./retention");
    maybePruneOldNotifications(store).catch((err) => {
      log.error("notification retention prune failed", { error: err.message });
    });
    await syncRpcCounters(store);
    rpcDownSince = null;
    if (rpcDownAlerted) {
      rpcDownAlerted = false;
      await clearAdminCondition(bot, "rpc-down", "Flare RPC is responding again.");
    }
    const lagThreshold = Number(process.env.BLOCK_LAG_ALERT_BLOCKS || 400);
    if (lag > lagThreshold) {
      await notifyAdmin(
        bot,
        "block-lag",
        `Flare watcher lag is ${lag} blocks (head ${head}, cursor ${cursor}).`
      );
    }
    return { ok: true, head, last: cursor, lag, capped: range.capped };
  } catch (err) {
    log.error("transaction poll failed", { error: err.message, code: err.code || null });
    try {
      await store.bumpCounter("errors", 1);
      await syncRpcCounters(store);
    } catch (countErr) {
      log.error("failed to record poll error", { error: countErr.message });
    }
    if (!rpcDownSince) {
      rpcDownSince = Date.now();
    }
    const downFor = Date.now() - rpcDownSince;
    const threshold = Number(process.env.RPC_DOWN_ALERT_MS || 5 * 60 * 1000);
    if (downFor >= threshold) {
      rpcDownAlerted = true;
      await notifyAdmin(
        bot,
        "rpc-down",
        `Flare RPC has been failing for ${Math.round(downFor / 60000)} min. Latest error: ${err.message}`
      );
    }
    return { ok: false, error: err };
  } finally {
    pollInProgress = false;
  }
}

function startWatcher({ bot, store }) {
  stopped = false;

  async function tick() {
    if (stopped) {
      return;
    }
    let pollResult;
    try {
      pollResult = await runPoll({ bot, store });
    } finally {
      if (!stopped) {
        const delay = pollDelayMs(pollResult);
        timer = setTimeout(tick, delay);
        timer.unref?.();
      }
    }
  }

  tick();
}

function stopWatcher() {
  stopped = true;
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
}

function resetWatcherForTests() {
  pollInProgress = false;
  stopped = false;
  rpcDownSince = null;
  rpcDownAlerted = false;
  syncedRpcFailures = 0;
  syncedRpcFallbacks = 0;
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
}

module.exports = {
  catchupCap,
  pollIntervalMs,
  pollDelayMs,
  computeScanRange,
  processRange,
  runPoll,
  startWatcher,
  stopWatcher,
  isPollInProgress,
  getWatcherRuntime,
  resetWatcherForTests,
};
