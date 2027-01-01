const { ethers } = require("ethers");
const { primaryCChainTxExplorerUrl, normalizeTxHash } = require("./explorerUrls");
const { txFeeWei, watchPaidTxFee } = require("./txFee");
const { formatFlrWei } = require("./crossChainDiff");
const { formatFiatEstimate, normalizeCurrency, DEFAULT_CURRENCY } = require("./currency");

function explorerLinkLabel(activity) {
  if (
    activity?.category === "fasset_mint" ||
    activity?.category === "fasset_redeem" ||
    activity?.explorerPath === "minting" ||
    activity?.explorerPath === "redemption"
  ) {
    return "See on FAssets explorer";
  }
  return "See on block explorer";
}

function formatTxIdWithExplorerLink({ txId, explorerUrl, idLabel = "Tx hash", linkLabel }) {
  const id = String(txId || "").trim();
  if (!id) {
    return [];
  }
  const lines = [`🔗 ${idLabel}: ${id}`];
  if (explorerUrl) {
    const label = linkLabel || "See on block explorer";
    lines.push(`🔍 ${label}: ${explorerUrl}`);
  }
  return lines;
}

function formatTxExplorerLines({ hash, activity, idLabel = "Tx hash" }) {
  const displayHash = normalizeTxHash(hash) || String(hash || "").trim();
  const url = primaryCChainTxExplorerUrl(hash, activity);
  return formatTxIdWithExplorerLink({
    txId: displayHash,
    explorerUrl: url,
    idLabel,
    linkLabel: explorerLinkLabel(activity),
  });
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
  explorerLinkLabel,
  formatTxIdWithExplorerLink,
  formatTxExplorerLines,
  formatTxFeeLine,
};