const { getProvider } = require("./chain");
const { collectTokenTransfers } = require("./txParse");
const { describeTransaction, getSelector, resolveFlareContext } = require("./txDescribe");
const { enrichFtsoClaimActivity } = require("./ftsoProviders");
const { augmentTokenTransfersWithFlareRewards } = require("./flareSystemRewards");
const { formatTxExplorerLines, formatTxFeeLine } = require("./txDisplay");
const { getDefaultStore } = require("./db");

function isTxHash(value) {
  return /^0x[a-fA-F0-9]{64}$/.test(value);
}

function isAddress(value) {
  return /^0x[a-fA-F0-9]{40}$/.test(value);
}

function resolveWatchAddress(tx, explicitWatch, watches) {
  if (explicitWatch) {
    return explicitWatch.toLowerCase();
  }

  const from = tx.from?.toLowerCase();
  const to = tx.to?.toLowerCase();

  for (const watch of watches) {
    const addr = watch.address.toLowerCase();
    if (addr === from || addr === to) {
      return addr;
    }
  }

  return from;
}

function formatDebugMessage({
  tx,
  receipt,
  watchAddress,
  tokenTransfers,
  activity,
  flareTarget,
  logMatches,
  nftCollection,
}) {
  const selector = getSelector(tx);
  const lines = [];

  lines.push("🔍 Transaction debug");
  lines.push("");
  for (const line of formatTxExplorerLines({ hash: tx.hash, activity })) {
    lines.push(line.replace(/^🔗 Tx:/, "🔗 Hash:"));
  }
  const feeLine = formatTxFeeLine({ tx, receipt, watchAddress });
  if (feeLine) {
    lines.push(feeLine);
  }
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

  lines.push("");
  lines.push(`📋 Activity: ${activity.summary}`);
  lines.push(`   Category: ${activity.category}`);
  if (activity.protocol) {
    lines.push(`   Protocol: ${activity.protocol}`);
  }
  if (activity.detail) {
    const detailLines = String(activity.detail).split("\n").filter(Boolean);
    if (detailLines.length === 1) {
      lines.push(`   Detail: ${detailLines[0]}`);
    } else {
      lines.push("   Detail:");
      for (const line of detailLines) {
        lines.push(`     ${line}`);
      }
    }
  }

  lines.push("");
  if (!tokenTransfers.length) {
    lines.push("🪙 Token movements: none matched for watch address");
  } else {
    lines.push("🪙 Token movements:");
    for (const t of tokenTransfers) {
      const direction = t.to === watchAddress ? "Received" : "Sent";
      lines.push(`   • ${direction} ${t.amount} ${t.symbol}`);
      lines.push(`     ${t.from} → ${t.to}`);
    }
  }

  return lines.join("\n");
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

  let watches = [];
  if (options.chatId != null) {
    const store = options.store || getDefaultStore();
    watches = await store.listWatches(options.chatId);
  }

  let explicitWatch = options.watchAddress?.toLowerCase();
  if (explicitWatch && !isAddress(explicitWatch)) {
    throw new Error("Invalid watch address.");
  }

  const watchAddress = resolveWatchAddress(tx, explicitWatch, watches);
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

  const { flareTarget, logMatches, nftCollection } = resolveFlareContext({
    tx,
    receipt,
    tokenTransfers,
    watchAddress,
  });

  return formatDebugMessage({
    tx,
    receipt,
    watchAddress,
    tokenTransfers,
    activity,
    flareTarget,
    logMatches,
    nftCollection,
  });
}

module.exports = {
  debugTransaction,
  formatDebugMessage,
  resolveWatchAddress,
  isTxHash,
  isAddress,
};
