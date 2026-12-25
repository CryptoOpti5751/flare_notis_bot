const DD_NFT_REWARDS_CONTRACT =
  "0xe4840f6d088e782b0e0a96baadf7114c064f9c66";

const SUMMARY = "Digital Dynamix NFT reward claim";
const DD_PROTOCOL = "Digital Dynamix";

/** Observed on DD NFT reward hub claims (Flare mainnet). */
const DD_NFT_REWARD_SELECTOR = "0xddd5e1b2";

function normalizeAddress(addr) {
  if (!addr) return null;
  return addr.toLowerCase();
}

function isDdNftRewardsContract(address) {
  return normalizeAddress(address) === DD_NFT_REWARDS_CONTRACT;
}

function rewardTransfers(tokenTransfers, watchAddress, contractAddress) {
  const watch = normalizeAddress(watchAddress);
  const contract = normalizeAddress(contractAddress);
  return (tokenTransfers || []).filter(
    (t) =>
      (t.from === contract || t.to === contract) &&
      (t.from === watch || t.to === watch)
  );
}

function formatTransferDetail(transfers, watch) {
  const received = transfers.filter((t) => t.to === watch);
  const sent = transfers.filter((t) => t.from === watch);
  if (received.length && !sent.length) {
    return received
      .map((t) => `Received ${t.amount} ${t.symbol}`)
      .join(", ");
  }
  if (sent.length && !received.length) {
    return sent.map((t) => `Sent ${t.amount} ${t.symbol}`).join(", ");
  }
  if (received.length || sent.length) {
    const parts = [];
    for (const t of sent) parts.push(`Sent ${t.amount} ${t.symbol}`);
    for (const t of received) parts.push(`Received ${t.amount} ${t.symbol}`);
    return parts.join(", ");
  }
  return undefined;
}

/**
 * @returns {{ category: string, summary: string, detail?: string, protocol?: string } | null}
 */
function describeDigitalDynamixNftReward({
  tx,
  watchAddress,
  tokenTransfers,
}) {
  if (!isDdNftRewardsContract(tx?.to)) {
    return null;
  }

  const watch = normalizeAddress(watchAddress);
  const from = normalizeAddress(tx.from);
  const viaContract = rewardTransfers(
    tokenTransfers,
    watch,
    DD_NFT_REWARDS_CONTRACT
  );

  if (from !== watch && !viaContract.length) {
    return null;
  }

  return {
    category: "dd_nft_reward_claim",
    summary: SUMMARY,
    detail: formatTransferDetail(viaContract, watch),
    protocol: DD_PROTOCOL,
  };
}

module.exports = {
  DD_NFT_REWARDS_CONTRACT,
  DD_NFT_REWARD_SELECTOR,
  SUMMARY,
  isDdNftRewardsContract,
  describeDigitalDynamixNftReward,
};