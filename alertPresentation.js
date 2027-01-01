const getPrice = require("./price");
const { INTERNAL_TRANSFER_SUMMARY } = require("./internalTransferAlerts");

async function buildTokenPriceMap(tokenTransfers, currency, priceFn) {
  const fn = priceFn || getPrice.getTokenPriceInfo;
  const displayCurrency = currency;
  const prices = new Map();
  for (const transfer of tokenTransfers || []) {
    const info =
      transfer.symbol === "FLR"
        ? await fn(null, true, displayCurrency)
        : await fn(transfer.contract, false, displayCurrency);
    prices.set(transfer, info);
  }
  const flrPriceInfo = await fn(null, true, displayCurrency);
  return { prices, flrPriceInfo };
}

function watchRecordForAddress(watches, watchAddress) {
  const lower = String(watchAddress).toLowerCase();
  const hit = (watches || []).find((w) => w.address?.toLowerCase() === lower);
  if (hit) {
    return { address: hit.address.toLowerCase(), nickname: hit.nickname || null };
  }
  return { address: lower, nickname: null };
}

/**
 * Single ERC-20 move between two addresses both watched in this chat.
 */
function isChatInternalWalletTransfer(tokenTransfers, chatWatches) {
  const watchSet = new Set(
    (chatWatches || []).map((w) => w.address?.toLowerCase()).filter(Boolean)
  );
  if (watchSet.size < 2) {
    return false;
  }
  const nonNative = (tokenTransfers || []).filter(
    (t) => t.symbol !== "FLR" || t.contract
  );
  if (nonNative.length !== 1) {
    return false;
  }
  const t = nonNative[0];
  const from = String(t.from).toLowerCase();
  const to = String(t.to).toLowerCase();
  return watchSet.has(from) && watchSet.has(to) && from !== to;
}

module.exports = {
  INTERNAL_TRANSFER_SUMMARY,
  buildTokenPriceMap,
  watchRecordForAddress,
  isChatInternalWalletTransfer,
};