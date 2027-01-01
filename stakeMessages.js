const { formatFlrWei } = require("./crossChainDiff");
const { pChainTxUrl } = require("./explorerUrls");
const { formatTxIdWithExplorerLink } = require("./txDisplay");
const { STAKE_TOOL, flarePortalLine } = require("./stakeLinks");

function watchedLabel(watch) {
  if (watch.nickname) {
    return `${watch.nickname} (${watch.address})`;
  }
  return watch.address;
}

function formatStakeAlert({ event, watch, pAddress }) {
  const wallet = watchedLabel(watch);
  let title;
  let body;
  switch (event.type) {
    case "S3": {
      const stake = event.stake;
      const amount = stake ? formatFlrWei(stake.amount) : "?";
      const node = stake ? stake.nodeId : "validator";
      title = "P-chain delegation is now active";
      body = `${amount} FLR is now actively delegated to ${node}.\nThis is validator staking on P-chain (not FSP / FTSO rewards).`;
      break;
    }
    case "S4":
      title = "P-chain stake period ended";
      body = `${formatFlrWei(event.amountWei)} FLR unlocked on P-chain (no longer staked).\nFunds are not on C-chain until you export/import.`;
      break;
    case "S6":
      title = "Unlocked FLR still on P-chain";
      body = `${formatFlrWei(event.amountWei)} FLR is available on P-chain after your stake ended.\nConsider exporting to C-chain if you need it on ${watch.address}.`;
      break;
    default:
      title = "P-chain stake update";
      body = `Activity for ${wallet}.`;
  }

  let message = `🥩 ${title}\n\n`;
  message += `👛 Wallet: ${wallet}\n`;
  if (pAddress) {
    message += `🔗 P-chain: ${pAddress}\n`;
  }
  if (event?.type === "S3" && event.txId) {
    for (const line of formatTxIdWithExplorerLink({
      txId: event.txId,
      explorerUrl: pChainTxUrl(event.txId),
      linkLabel: "See on P-chain explorer",
    })) {
      message += `${line}\n`;
    }
  }
  message += `\n${body}\n\n`;
  message += `ℹ️ Stake tool: ${STAKE_TOOL}\n${flarePortalLine()}`;
  return message;
}

function formatValidatorRewardAlert({ watch, claimableWei }) {
  const amount = formatFlrWei(claimableWei);
  const wallet = watchedLabel(watch);
  let message = "💰 Validator staking rewards claimable\n\n";
  message += `👛 Wallet: ${wallet}\n`;
  message += `~${amount} FLR unclaimed **validator staking** rewards (not FSP / FTSO).\n`;
  message += "Claim via the Flare portal or stake tool.\n\n";
  message += `ℹ️ ${STAKE_TOOL}\n${flarePortalLine()}`;
  return message;
}

module.exports = {
  formatStakeAlert,
  formatValidatorRewardAlert,
  STAKE_TOOL,
};