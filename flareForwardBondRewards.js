const WFLR_CONTRACT = "0x1d80c49bbbcd1c0911346656b529df9e5c2f783d";
const BOND_REWARD_SELECTOR = "0x5111530b";

const BOND_REWARD_CONTRACTS = new Set([
  "0x43efe3ec5084762f8ba0ddc6478a8c6b27810811",
  "0x432ebe4bb53a6f606ea6ef23d768e449598ecece",
]);

const SUMMARY = "Claimed FlareForward NFT bond distribution";

function normalizeAddress(addr) {
  if (!addr) return null;
  return addr.toLowerCase();
}

function isBondRewardContract(address) {
  const addr = normalizeAddress(address);
  return addr != null && BOND_REWARD_CONTRACTS.has(addr);
}

function isWflrTransfer(transfer) {
  if (!transfer) return false;
  if (transfer.symbol === "WFLR") return true;
  return normalizeAddress(transfer.contract) === WFLR_CONTRACT;
}

/**
 * @returns {{ category: string, summary: string, detail?: string, protocol?: string } | null}
 */
function describeFlareForwardBondReward({
  tx,
  selectors,
  watchAddress,
  tokenTransfers,
}) {
  const contract = normalizeAddress(tx?.to);
  if (!isBondRewardContract(contract)) {
    return null;
  }
  if (!selectors?.includes(BOND_REWARD_SELECTOR)) {
    return null;
  }

  const watch = normalizeAddress(watchAddress);

  const wflrWithContract = (tokenTransfers || []).filter(
    (t) =>
      isWflrTransfer(t) &&
      (t.from === contract || t.to === contract) &&
      (t.from === watch || t.to === watch)
  );

  if (!wflrWithContract.length) {
    return null;
  }

  const received = wflrWithContract.filter((t) => t.to === watch);
  const sent = wflrWithContract.filter((t) => t.from === watch);

  let detail;
  if (received.length && !sent.length) {
    detail = received
      .map((t) => `Received ${t.amount} WFLR`)
      .join(", ");
  } else if (sent.length && !received.length) {
    detail = sent.map((t) => `Sent ${t.amount} WFLR`).join(", ");
  } else if (received.length || sent.length) {
    const parts = [];
    for (const t of sent) parts.push(`Sent ${t.amount} WFLR`);
    for (const t of received) parts.push(`Received ${t.amount} WFLR`);
    detail = parts.join(", ");
  }

  return {
    category: "flareforward_bond_reward_claim",
    summary: SUMMARY,
    detail,
    protocol: "FlareForward",
  };
}

module.exports = {
  WFLR_CONTRACT,
  BOND_REWARD_SELECTOR,
  BOND_REWARD_CONTRACTS,
  SUMMARY,
  isBondRewardContract,
  describeFlareForwardBondReward,
};