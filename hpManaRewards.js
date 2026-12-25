const HP_MANA_REWARDS_CONTRACT =
  "0xcb35b91a9f9b43d692537ccc528ebffc885603e8";
const HP_MANA_REWARD_SELECTOR = "0x5111530b";
const WFLR_CONTRACT = "0x1d80c49bbbcd1c0911346656b529df9e5c2f783d";

const SUMMARY = "HP/Mana Player NFT rewards claim";

function normalizeAddress(addr) {
  if (!addr) return null;
  return addr.toLowerCase();
}

function isWflrTransfer(transfer) {
  if (!transfer) return false;
  if (transfer.symbol === "WFLR") return true;
  return transfer.contract === WFLR_CONTRACT;
}

/**
 * @returns {{ category: string, summary: string, detail?: string } | null}
 */
function describeHpManaWflrReward({
  tx,
  selectors,
  watchAddress,
  tokenTransfers,
}) {
  if (normalizeAddress(tx?.to) !== HP_MANA_REWARDS_CONTRACT) {
    return null;
  }
  if (!selectors?.includes(HP_MANA_REWARD_SELECTOR)) {
    return null;
  }

  const watch = normalizeAddress(watchAddress);
  const contract = HP_MANA_REWARDS_CONTRACT;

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
    category: "hp_mana_reward_claim",
    summary: SUMMARY,
    detail,
  };
}

module.exports = {
  HP_MANA_REWARDS_CONTRACT,
  HP_MANA_REWARD_SELECTOR,
  SUMMARY,
  describeHpManaWflrReward,
};