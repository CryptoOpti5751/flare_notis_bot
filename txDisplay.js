const { ethers } = require("ethers");
const { primaryCChainTxExplorerUrl } = require("./explorerUrls");
const { txFeeWei, watchPaidTxFee } = require("./txFee");
const { formatFlrWei } = require("./crossChainDiff");
const { formatFiatEstimate, normalizeCurrency, DEFAULT_CURRENCY } = require("./currency");

function formatTxExplorerLines({ hash, activity }) {
  const url = primaryCChainTxExplorerUrl(hash, activity);
  if (!url) {
    return [`🔗 Tx: ${hash}`];
  }
  return [`🔗 Tx: ${url}`];
}

function formatTxFeeLine({ tx, receipt, watchAddress, flrPriceInfo, currency }) {
  if (!watchPaidTxFee(tx, watchAddress)) {
    return null;
  }
  const feeWei = txFeeWei(tx, receipt);
  if (feeWei == null || feeWei <= 0n) {
    return null;
  }
  const amount = formatFlrWei(feeWei);
  const displayCurrency = normalizeCurrency(currency) || DEFAULT_CURRENCY;
  let suffix = "";
  if (flrPriceInfo?.price) {
    const priceCurrency = normalizeCurrency(flrPriceInfo.currency) || displayCurrency;
    suffix = formatFiatEstimate(
      ethers.formatUnits(feeWei, 18),
      flrPriceInfo.price,
      priceCurrency
    );
  }
  return `⛽ Fee paid: ${amount} FLR${suffix}`;
}

module.exports = {
  formatTxExplorerLines,
  formatTxFeeLine,
};