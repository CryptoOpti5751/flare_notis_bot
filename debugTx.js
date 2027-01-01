const { getProvider } = require("./chain");
const { collectTokenTransfers } = require("./txParse");
const { describeTransaction, getSelector, resolveFlareContext } = require("./txDescribe");
const { enrichFtsoClaimActivity } = require("./ftsoProviders");
const { augmentTokenTransfersWithFlareRewards } = require("./flareSystemRewards");
const { getDefaultStore } = require("./db");
const { FLARECAT_FXRP_SENDER } = require("./flareCatFxrpReward");
const { formatAlertMessage, FIAT_AT_CURRENT_NOTE } = require("./notify");
const { INTERNAL_TRANSFER_SUMMARY } = require("./internalTransferAlerts");
const {
  buildTokenPriceMap,
  watchRecordForAddress,
  isChatInternalWalletTransfer,
} = require("./alertPresentation");

const ERC20_TRANSFER_TOPIC =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

function isTxHash(value) {
  return /^0x[a-fA-F0-9]{64}$/.test(value);
}

function isAddress(value) {
  return /^0x[a-fA-F0-9]{40}$/.test(value);
}

function topicToAddress(topic) {
  if (!topic || topic.length < 66) {
    return null;
  }
  return `0x${topic.slice(-40).toLowerCase()}`;
}

function watchedAddresses(watches) {
  return (watches || [])
    .map((w) => w.address?.toLowerCase())
    .filter(Boolean);
}

/**
 * Prefer a watched wallet that received/sent tokens in the tx over tx.from
 * (e.g. FlareCat batch payouts where a relayer pays gas).
 */
function findWatchedInTransferLogs(receipt, watchAddrs) {
  if (!receipt?.logs?.length || !watchAddrs.length) {
    return null;
  }
  const watchSet = new Set(watchAddrs);
  let flareCatRecipient = null;
  let anyHit = null;

  for (const log of receipt.logs) {
    if (log.topics?.[0]?.toLowerCase() !== ERC20_TRANSFER_TOPIC) {
      continue;
    }
    const from = topicToAddress(log.topics[1]);
    const to = topicToAddress(log.topics[2]);
    if (to && watchSet.has(to) && from === FLARECAT_FXRP_SENDER) {
      flareCatRecipient = to;
    }
    if (to && watchSet.has(to)) {
      anyHit = anyHit || to;
    }
    if (from && watchSet.has(from)) {
      anyHit = anyHit || from;
    }
  }

  return flareCatRecipient || anyHit;
}

function flareCatFxrpRecipients(receipt) {
  const out = [];
  if (!receipt?.logs?.length) {
    return out;
  }
  for (const log of receipt.logs) {
    if (log.topics?.[0]?.toLowerCase() !== ERC20_TRANSFER_TOPIC) {
      continue;
    }
    const from = topicToAddress(log.topics[1]);
    const to = topicToAddress(log.topics[2]);
    if (from === FLARECAT_FXRP_SENDER && to) {
      out.push(to);
    }
  }
  return out;
}

function resolveWatchAddress(tx, explicitWatch, watches, receipt) {
  if (explicitWatch) {
    return explicitWatch.toLowerCase();
  }

  const from = tx.from?.toLowerCase();
  const to = tx.to?.toLowerCase();
  const watchAddrs = watchedAddresses(watches);

  const fromLogs = findWatchedInTransferLogs(receipt, watchAddrs);
  if (fromLogs) {
    return fromLogs;
  }

  for (const addr of watchAddrs) {
    if (addr === from || addr === to) {
      return addr;
    }
  }

  return from;
}

function normalizeTxFields(tx) {
  return {
    hash: String(tx.hash).toLowerCase(),
    from: tx.from?.toLowerCase() || null,
    to: tx.to?.toLowerCase() || null,
    value: typeof tx.value === "bigint" ? tx.value : BigInt(tx.value || 0),
    data: tx.data || "0x",
  };
}

function formatDebugTechnicalAppendix({
  tx,
  receipt,
  watchAddress,
  activity,
  flareTarget,
  logMatches,
  nftCollection,
  tokenTransfers,
}) {
  const selector = getSelector(tx);
  const lines = [];

  lines.push("");
  lines.push("─── Debug details ───");
  lines.push(`👤 Watch context: ${watchAddress}`);
  lines.push(`📦 Block: ${receipt.blockNumber}`);
  lines.push(`✅ Status: ${receipt.status === 1 ? "success" : "failed"}`);
  lines.push(`📤 From: ${tx.from}`);
  lines.push(`📥 To: ${tx.to || "(contract creation)"}`);

  const fromMatch = tx.from?.toLowerCase() === watchAddress?.toLowerCase();
  const toMatch = tx.to?.toLowerCase() === watchAddress?.toLowerCase();
  if (watchAddress && !fromMatch && !toMatch) {
    lines.push(
      "📥 Match: Transfer log or internal call (tx.from/tx.to is not the watch address)"
    );
  }

  if (selector) {
    lines.push(`🧩 Selector: ${selector}`);
  }

  if (flareTarget) {
    lines.push(
      `🏷 Primary protocol: ${flareTarget.name} (${flareTarget.protocol})`
    );
  }

  if (nftCollection && nftCollection.address !== flareTarget?.address) {
    lines.push(
      `🖼 NFT collection (log): ${nftCollection.name} (${nftCollection.protocol})`
    );
  }

  if (logMatches?.length) {
    lines.push(`📜 Registry matches in logs/transfers (${logMatches.length}):`);
    for (const match of logMatches.slice(0, 6)) {
      lines.push(`   • ${match.name} (${match.protocol})`);
    }
    if (logMatches.length > 6) {
      lines.push(`   … +${logMatches.length - 6} more`);
    }
  }

  lines.push(`   Category: ${activity.category}`);
  if (activity.protocol) {
    lines.push(`   Protocol: ${activity.protocol}`);
  }

  if (!tokenTransfers.length) {
    lines.push("🪙 Token movements: none matched for watch address");
    if (
      watchAddress?.toLowerCase() === tx.from?.toLowerCase() &&
      tx.to?.toLowerCase() === FLARECAT_FXRP_SENDER
    ) {
      const recipients = flareCatFxrpRecipients(receipt);
      if (recipients.length === 1) {
        lines.push(
          `💡 FlareCat paid FXRP to ${recipients[0]} — use /debugtx ${tx.hash} ${recipients[0]} for the recipient view`
        );
      } else if (recipients.length > 1) {
        lines.push(
          `💡 FlareCat batch: ${recipients.length} FXRP recipients — pass the wallet you care about as the second argument`
        );
      }
    }
  }

  return lines.join("\n");
}

/** @deprecated use formatDebugTechnicalAppendix; kept for tests */
function formatDebugMessage(args) {
  return formatDebugTechnicalAppendix(args);
}

/**
 * @param {string} txHash
 * @param {object} options
 * @param {string} [options.watchAddress]
 * @param {number|string} [options.chatId] when set, prefer this user's watched addresses
 */
async function debugTransaction(txHash, options = {}) {
  const hash = txHash.toLowerCase();
  if (!isTxHash(hash)) {
    throw new Error("Invalid transaction hash (expected 0x + 64 hex chars).");
  }

  const provider = options.provider || getProvider();
  const tx = await provider.getTransaction(hash);
  if (!tx) {
    throw new Error("Transaction not found on Flare RPC.");
  }

  const receipt = await provider.getTransactionReceipt(hash);
  if (!receipt) {
    throw new Error("Transaction receipt not found (tx may be pending).");
  }

  const block =
    options.block ||
    (receipt.blockNumber != null
      ? await provider.getBlock(receipt.blockNumber)
      : null);
  const blockTimestamp =
    block?.timestamp ?? Math.floor(Date.now() / 1000);

  let watches = [];
  const store = options.store || getDefaultStore();
  if (options.chatId != null) {
    watches = await store.listWatches(options.chatId);
  }

  let explicitWatch = options.watchAddress?.toLowerCase();
  if (explicitWatch && !isAddress(explicitWatch)) {
    throw new Error("Invalid watch address.");
  }

  const watchAddress = resolveWatchAddress(tx, explicitWatch, watches, receipt);
  let tokenTransfers = await collectTokenTransfers(
    provider,
    tx,
    receipt,
    watchAddress
  );
  tokenTransfers = augmentTokenTransfersWithFlareRewards(
    receipt,
    watchAddress,
    tokenTransfers
  );

  let activity = describeTransaction({
    tx,
    receipt,
    watchAddress,
    tokenTransfers,
  });
  activity = await enrichFtsoClaimActivity(activity, { provider });

  const internalWalletTransfer = isChatInternalWalletTransfer(
    tokenTransfers,
    watches
  );
  let displayActivity = activity;
  if (internalWalletTransfer) {
    displayActivity = {
      ...activity,
      category: "internal_wallet_transfer",
      summary: INTERNAL_TRANSFER_SUMMARY,
    };
  }

  const { flareTarget, logMatches, nftCollection } = resolveFlareContext({
    tx,
    receipt,
    tokenTransfers,
    watchAddress,
  });

  let currency = options.currency;
  if (currency == null && options.chatId != null) {
    currency = await store.getAlertCurrency(options.chatId);
  }

  const priceFn = options.getTokenPriceInfo;
  const { prices, flrPriceInfo } = await buildTokenPriceMap(
    tokenTransfers,
    currency,
    priceFn
  );

  const watch = watchRecordForAddress(watches, watchAddress);
  const txNorm = normalizeTxFields(tx);

  const alertBody = formatAlertMessage({
    activity: displayActivity,
    tokenTransfers,
    watch,
    tx: txNorm,
    receipt,
    blockTimestamp,
    prices,
    flrPriceInfo,
    currency,
    chatWatches: watches,
    internalWalletTransfer,
    titleLine: "🔍 Transaction debug",
  });

  const appendix = formatDebugTechnicalAppendix({
    tx: txNorm,
    receipt,
    watchAddress,
    tokenTransfers,
    activity,
    flareTarget,
    logMatches,
    nftCollection,
  });

  return `${alertBody}${appendix}`;
}

module.exports = {
  debugTransaction,
  formatDebugMessage,
  formatDebugTechnicalAppendix,
  resolveWatchAddress,
  findWatchedInTransferLogs,
  isTxHash,
  isAddress,
  FIAT_AT_CURRENT_NOTE,
};