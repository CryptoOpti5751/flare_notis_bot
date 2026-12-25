const { formatFlrWei } = require("./crossChainDiff");
const STAKE_TOOL =
  "https://dev.flare.network/network/guides/using-flare-stake-tool";

function watchedLabel(watch) {
  if (watch.nickname) {
    return `${watch.nickname} (${watch.address})`;
  }
  return watch.address;
}

function formatCrossChainAlert({ event, watch, pAddress }) {
  const wallet = watchedLabel(watch);
  const amount = formatFlrWei(event.amountWei);
  let title;
  let body;
  switch (event.type) {
    case "P1":
      title = "Cross-chain: export from C-chain started";
      body = `${amount} FLR left your C-chain balance and is waiting to be imported on P-chain.\nComplete the import step in the Flare portal or stake tool.`;
      break;
    case "P2":
      title = "Cross-chain: import to P-chain completed";
      body = `${amount} FLR is now available on your P-chain balance.`;
      break;
    case "P3":
      title = "Cross-chain: export from P-chain started";
      body = `${amount} FLR was exported from P-chain and is waiting to be imported on C-chain (${watch.address}).`;
      break;
    case "P4":
      title = "Cross-chain: import to C-chain completed";
      body = `${amount} FLR arrived on your C-chain wallet ${watch.address}.`;
      break;
    case "P5":
      if (event.lane === "p_to_c") {
        title = "Cross-chain: funds waiting on C-chain import";
        body = `${amount} FLR was exported from P-chain but has not been imported to C-chain yet.\nFinish the import for ${watch.address}.`;
      } else {
        title = "Cross-chain: funds waiting on P-chain import";
        body = `${amount} FLR was exported from C-chain but has not been imported on P-chain yet.\nComplete the P-chain import for this wallet.`;
      }
      break;
    default:
      title = "Cross-chain update";
      body = `Activity on ${wallet}.`;
  }

  let message = `🌉 ${title}\n\n`;
  message += `👛 Wallet: ${wallet}\n`;
  if (pAddress) {
    message += `🔗 P-chain: ${pAddress}\n`;
  }
  message += `\n${body}\n\n`;
  message += `ℹ️ Guide: ${STAKE_TOOL}`;
  return message;
}

module.exports = {
  formatCrossChainAlert,
  STAKE_TOOL,
};