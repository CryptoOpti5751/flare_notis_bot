const { ethers } = require("ethers");
const { lookupDdContract } = require("./digitalDynamixNft");

const DD_NFT_REWARDS_CONTRACT =
  "0xe4840f6d088e782b0e0a96baadf7114c064f9c66";

const SUMMARY = "Digital Dynamix NFT reward claim";
const DD_PROTOCOL = "Digital Dynamix";

/** Observed on DD NFT reward hub claims (Flare mainnet). */
const DD_NFT_REWARD_SELECTOR = "0xddd5e1b2";

/** DD rewards hub: claimer, tokenId, collection (all indexed). */
const DD_REWARD_CLAIMED_TOPIC =
  "0xe01dfa3d99f603e1f97155c860de5fae85117a2ee58e9e17f89054123378c66d";

const claimIface = new ethers.Interface([
  "function claim(uint256 tokenId, address collection)",
]);

function normalizeAddress(addr) {
  if (!addr) return null;
  return addr.toLowerCase();
}

function isDdNftRewardsContract(address) {
  return normalizeAddress(address) === DD_NFT_REWARDS_CONTRACT;
}

function topicToAddress(topic) {
  if (!topic || topic.length < 66) return null;
  return (`0x${String(topic).slice(26)}`).toLowerCase();
}

function displayCollectionName(meta) {
  if (!meta?.name) return null;
  return meta.name
    .replace(/\s*\(base\)\s*/i, "")
    .replace(/\s*\(base mint\)\s*/i, "")
    .trim();
}

/**
 * @returns {{ collectionAddress: string, tokenId: bigint, meta: object|null }[]}
 */
function parseRewardClaimsFromReceipt(receipt, watchAddress) {
  const watch = normalizeAddress(watchAddress);
  const claims = [];
  const seen = new Set();

  for (const log of receipt?.logs || []) {
    if (normalizeAddress(log.address) !== DD_NFT_REWARDS_CONTRACT) continue;
    if (!log.topics?.length || log.topics[0] !== DD_REWARD_CLAIMED_TOPIC) continue;

    const claimer = topicToAddress(log.topics[1]);
    if (claimer !== watch) continue;

    const collectionAddress = topicToAddress(log.topics[3]);
    if (!collectionAddress) continue;

    let tokenId = 0n;
    if (log.topics[2]) {
      try {
        tokenId = BigInt(log.topics[2]);
      } catch {
        tokenId = 0n;
      }
    }

    const key = `${collectionAddress}:${tokenId}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const meta = lookupDdContract(collectionAddress);
    claims.push({ collectionAddress, tokenId, meta });
  }

  return claims;
}

function parseRewardClaimFromCalldata(tx, watchAddress) {
  const watch = normalizeAddress(watchAddress);
  if (normalizeAddress(tx?.from) !== watch) return null;
  if (getSelector(tx) !== DD_NFT_REWARD_SELECTOR) return null;

  try {
    const parsed = claimIface.parseTransaction({
      data: tx.data,
      value: tx.value ?? 0n,
    });
    if (!parsed || parsed.name !== "claim") return null;
    const collectionAddress = normalizeAddress(parsed.args.collection);
    if (!collectionAddress) return null;
    return {
      collectionAddress,
      tokenId: BigInt(parsed.args.tokenId ?? 0),
      meta: lookupDdContract(collectionAddress),
    };
  } catch {
    return null;
  }
}

function getSelector(tx) {
  const data = tx?.data;
  if (!data || data === "0x" || data.length < 10) return null;
  return data.slice(0, 10).toLowerCase();
}

function resolveRewardCollections({ tx, receipt, watchAddress }) {
  const fromReceipt = parseRewardClaimsFromReceipt(receipt, watchAddress);
  if (fromReceipt.length) {
    return fromReceipt;
  }
  const fromCalldata = parseRewardClaimFromCalldata(tx, watchAddress);
  return fromCalldata ? [fromCalldata] : [];
}

function formatCollectionDetail(claims) {
  const labels = [];
  const seen = new Set();
  for (const claim of claims) {
    const label =
      displayCollectionName(claim.meta) || claim.collectionAddress || null;
    if (!label || seen.has(label)) continue;
    seen.add(label);
    labels.push(label);
  }
  if (!labels.length) return undefined;
  return labels.join(", ");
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

function buildRewardDetail({ claims, tokenTransfers, watch }) {
  const collectionPart = formatCollectionDetail(claims);
  const transferPart = formatTransferDetail(
    rewardTransfers(tokenTransfers, watch, DD_NFT_REWARDS_CONTRACT),
    watch
  );
  if (collectionPart && transferPart) {
    return `${collectionPart} — ${transferPart}`;
  }
  return collectionPart || transferPart;
}

/**
 * @returns {{ category: string, summary: string, detail?: string, protocol?: string } | null}
 */
function describeDigitalDynamixNftReward({
  tx,
  receipt,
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
  const claims = resolveRewardCollections({ tx, receipt, watchAddress });

  if (from !== watch && !viaContract.length && !claims.length) {
    return null;
  }

  return {
    category: "dd_nft_reward_claim",
    summary: SUMMARY,
    detail: buildRewardDetail({ claims, tokenTransfers, watch }),
    protocol: DD_PROTOCOL,
  };
}

module.exports = {
  DD_NFT_REWARDS_CONTRACT,
  DD_NFT_REWARD_SELECTOR,
  DD_REWARD_CLAIMED_TOPIC,
  SUMMARY,
  isDdNftRewardsContract,
  parseRewardClaimsFromReceipt,
  parseRewardClaimFromCalldata,
  displayCollectionName,
  describeDigitalDynamixNftReward,
};