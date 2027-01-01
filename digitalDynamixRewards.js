const { ethers } = require("ethers");
const { erc20Iface } = require("./txParse");
const { lookupDdContract } = require("./digitalDynamixNft");

const DD_NFT_REWARDS_CONTRACT =
  "0xe4840f6d088e782b0e0a96baadf7114c064f9c66";
const DYNMX_CONTRACT = "0x79bc03d5cfa057fa805f3eed30b8b3b2ae8a3f81";
const WFLR_CONTRACT = "0x1d80c49bbbcd1c0911346656b529df9e5c2f783d";

const SUMMARY = "Digital Dynamix NFT reward claim";
const DD_PROTOCOL = "Digital Dynamix";

/** Observed on DD NFT reward hub claims (Flare mainnet). */
const DD_NFT_REWARD_SELECTOR = "0xddd5e1b2";
/** Observed on per-collection DD NFT reward claim contracts (e.g. Block Bonez). */
const DD_COLLECTION_REWARD_SELECTOR = "0x379607f5";

/** DD rewards hub: claimer, rewardPeriodId, collection (all indexed). */
const DD_REWARD_CLAIMED_TOPIC =
  "0xe01dfa3d99f603e1f97155c860de5fae85117a2ee58e9e17f89054123378c66d";

const KNOWN_REWARD_TOKEN_SYMBOL = new Map([
  [DYNMX_CONTRACT, "DYNMX"],
  [WFLR_CONTRACT, "WFLR"],
]);

const claimIface = new ethers.Interface([
  "function claim(uint256 rewardPeriodId, address collection)",
]);

const collectionClaimIface = new ethers.Interface([
  "function claim(uint256 rewardPeriodId)",
]);

function normalizeAddress(addr) {
  if (!addr) return null;
  return addr.toLowerCase();
}

function logIndexOf(log) {
  return Number(log?.logIndex ?? log?.index ?? 0);
}

function isDdNftRewardsContract(address) {
  return normalizeAddress(address) === DD_NFT_REWARDS_CONTRACT;
}

function isDdCollectionRewardContract(tx) {
  const meta = lookupDdContract(tx?.to);
  if (!meta?.roles?.includes("dd_nft_reward_claim")) {
    return null;
  }
  if (isDdNftRewardsContract(tx?.to)) {
    return null;
  }
  return meta;
}

function resolveDdRewardTarget(tx) {
  if (isDdNftRewardsContract(tx?.to)) {
    return { kind: "hub" };
  }
  const collectionMeta = isDdCollectionRewardContract(tx);
  if (collectionMeta) {
    return { kind: "collection", meta: collectionMeta };
  }
  return null;
}

function parseCollectionRewardClaimFromCalldata(tx, watchAddress, contractMeta) {
  const watch = normalizeAddress(watchAddress);
  if (normalizeAddress(tx?.from) !== watch) {
    return null;
  }
  if (getSelector(tx) !== DD_COLLECTION_REWARD_SELECTOR) {
    return null;
  }
  try {
    const parsed = collectionClaimIface.parseTransaction({
      data: tx.data,
      value: tx.value ?? 0n,
    });
    if (!parsed || parsed.name !== "claim") {
      return null;
    }
    const collectionAddress = normalizeAddress(contractMeta?.ddRewardCollection);
    const collectionMeta = collectionAddress
      ? lookupDdContract(collectionAddress)
      : null;
    return {
      collectionAddress: collectionAddress || normalizeAddress(tx?.to),
      rewardPeriodId: BigInt(parsed.args.rewardPeriodId ?? 0),
      meta: collectionMeta || contractMeta,
      payoutText: null,
      logIndex: null,
    };
  } catch {
    return null;
  }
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

function tokenSymbol(contractAddress) {
  const addr = normalizeAddress(contractAddress);
  return KNOWN_REWARD_TOKEN_SYMBOL.get(addr) || null;
}

/**
 * Hub log data: uint256 count, then `count` reward amounts (wei).
 * @returns {bigint[]}
 */
function parseAmountsFromHubData(data) {
  if (!data || data === "0x") return [];
  const hex = data.slice(2);
  const words = [];
  for (let i = 0; i < hex.length; i += 64) {
    words.push(BigInt(`0x${hex.slice(i, i + 64)}`));
  }
  if (!words.length) return [];
  const count = Number(words[0]);
  if (count > 0 && count < 32 && words.length >= count + 1) {
    return words.slice(1, 1 + count);
  }
  return words;
}

/**
 * ERC-20 transfers from rewards hub to watch between two log indexes.
 * @returns {{ contract: string, symbol: string, value: bigint, amount: string }[]}
 */
function hubPayoutTransfers(receipt, watchAddress, afterLogIndex, beforeLogIndex) {
  const watch = normalizeAddress(watchAddress);
  const hub = DD_NFT_REWARDS_CONTRACT;
  const out = [];

  for (const log of receipt?.logs || []) {
    const idx = logIndexOf(log);
    if (idx <= afterLogIndex || idx >= beforeLogIndex) continue;
    let parsed;
    try {
      parsed = erc20Iface.parseLog(log);
    } catch {
      continue;
    }
    if (!parsed || parsed.name !== "Transfer") continue;
    const from = normalizeAddress(parsed.args.from);
    const to = normalizeAddress(parsed.args.to);
    if (from !== hub || to !== watch) continue;
    const contract = normalizeAddress(log.address);
    const symbol = tokenSymbol(contract) || "TOKEN";
    const value = BigInt(parsed.args.value);
    out.push({
      contract,
      symbol,
      value,
      amount: ethers.formatUnits(value, 18),
    });
  }

  return out;
}

function formatPayoutParts(amounts, transfers) {
  if (!amounts.length) return null;
  const parts = [];
  for (let i = 0; i < amounts.length; i += 1) {
    const transfer = transfers[i];
    const wei = amounts[i];
    if (transfer && transfer.value === wei) {
      parts.push(`${transfer.amount} ${transfer.symbol}`);
      continue;
    }
    if (transfer?.symbol) {
      parts.push(`${ethers.formatUnits(wei, 18)} ${transfer.symbol}`);
      continue;
    }
    parts.push(ethers.formatUnits(wei, 18));
  }
  return parts.length ? parts.join(", ") : null;
}

function formatRewardPeriodLabel(rewardPeriodId) {
  if (rewardPeriodId == null || rewardPeriodId <= 0n) {
    return null;
  }
  return `reward period ${rewardPeriodId.toString()}`;
}

function formatClaimLine(claim) {
  const name =
    displayCollectionName(claim.meta) ||
    claim.collectionAddress ||
    "NFT";
  const period = formatRewardPeriodLabel(claim.rewardPeriodId);
  return period ? `${name} (${period})` : name;
}

/** @deprecated Use formatClaimLine */
const formatNftClaimLine = formatClaimLine;

/**
 * @returns {object[]}
 */
function parseRewardClaimsFromReceipt(receipt, watchAddress) {
  const watch = normalizeAddress(watchAddress);
  const claims = [];
  const seen = new Set();
  const hubLogs = (receipt?.logs || [])
    .filter(
      (log) =>
        normalizeAddress(log.address) === DD_NFT_REWARDS_CONTRACT &&
        log.topics?.[0] === DD_REWARD_CLAIMED_TOPIC &&
        topicToAddress(log.topics[1]) === watch
    )
    .sort((a, b) => logIndexOf(a) - logIndexOf(b));

  let previousHubIndex = -1;
  for (const log of hubLogs) {
    const collectionAddress = topicToAddress(log.topics[3]);
    if (!collectionAddress) continue;

    let rewardPeriodId = 0n;
    try {
      rewardPeriodId = BigInt(log.topics[2] ?? 0);
    } catch {
      rewardPeriodId = 0n;
    }

    const key = `${collectionAddress}:${rewardPeriodId}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const hubIdx = logIndexOf(log);
    const amounts = parseAmountsFromHubData(log.data);
    const transfers = hubPayoutTransfers(
      receipt,
      watch,
      previousHubIndex,
      hubIdx
    );
    const payoutText = formatPayoutParts(amounts, transfers);

    const meta = lookupDdContract(collectionAddress);
    claims.push({
      collectionAddress,
      rewardPeriodId,
      meta,
      payoutText,
      logIndex: hubIdx,
    });
    previousHubIndex = hubIdx;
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
      rewardPeriodId: BigInt(parsed.args.rewardPeriodId ?? 0),
      meta: lookupDdContract(collectionAddress),
      payoutText: null,
      logIndex: null,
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

function resolveRewardClaims({ tx, receipt, watchAddress }) {
  const fromReceipt = parseRewardClaimsFromReceipt(receipt, watchAddress);
  if (fromReceipt.length) {
    return fromReceipt;
  }
  const fromHubCalldata = parseRewardClaimFromCalldata(tx, watchAddress);
  if (fromHubCalldata) {
    return [fromHubCalldata];
  }
  const target = resolveDdRewardTarget(tx);
  if (target?.kind === "collection") {
    const fromCollection = parseCollectionRewardClaimFromCalldata(
      tx,
      watchAddress,
      target.meta
    );
    if (fromCollection) {
      return [fromCollection];
    }
  }
  return [];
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

function buildRewardDetail({ claims, tokenTransfers, watch, receipt }) {
  const withPayout = claims.filter((c) => c.payoutText);
  if (withPayout.length) {
    return withPayout.map(formatClaimLine).join("\n");
  }

  if (claims.length) {
    return claims.map(formatClaimLine).join("\n");
  }

  if (receipt) {
    const reparsed = parseRewardClaimsFromReceipt(receipt, watch);
    if (reparsed.some((c) => c.payoutText)) {
      return reparsed.map(formatClaimLine).join("\n");
    }
  }

  return formatTransferDetail(
    rewardTransfers(tokenTransfers, watch, DD_NFT_REWARDS_CONTRACT),
    watch
  );
}

/**
 * @returns {{ category: string, summary: string, detail?: string, protocol?: string } | null}
 */
function collectionRewardPayouts(tokenTransfers, watchAddress, rewardContract) {
  const watch = normalizeAddress(watchAddress);
  const sender = normalizeAddress(rewardContract);
  if (!sender) {
    return [];
  }
  return (tokenTransfers || []).filter(
    (t) => normalizeAddress(t.from) === sender && normalizeAddress(t.to) === watch
  );
}

function describeDigitalDynamixNftReward({
  tx,
  receipt,
  watchAddress,
  tokenTransfers,
}) {
  const watch = normalizeAddress(watchAddress);
  const from = normalizeAddress(tx.from);
  const target = resolveDdRewardTarget(tx);
  const claims = resolveRewardClaims({ tx, receipt, watchAddress });
  const viaHub = rewardTransfers(
    tokenTransfers,
    watch,
    DD_NFT_REWARDS_CONTRACT
  );
  const viaCollection =
    target?.kind === "collection"
      ? collectionRewardPayouts(tokenTransfers, watch, tx?.to)
      : [];

  const watchInvolved =
    from === watch || claims.length || viaHub.length || viaCollection.length;

  if (!target && !claims.length && !viaHub.length) {
    return null;
  }
  if (!watchInvolved) {
    return null;
  }

  return {
    category: "dd_nft_reward_claim",
    summary: SUMMARY,
    detail: buildRewardDetail({ claims, tokenTransfers, watch, receipt }),
    protocol: DD_PROTOCOL,
  };
}

module.exports = {
  DD_NFT_REWARDS_CONTRACT,
  DD_NFT_REWARD_SELECTOR,
  DD_COLLECTION_REWARD_SELECTOR,
  DD_REWARD_CLAIMED_TOPIC,
  SUMMARY,
  isDdNftRewardsContract,
  parseAmountsFromHubData,
  parseRewardClaimsFromReceipt,
  parseRewardClaimFromCalldata,
  displayCollectionName,
  formatRewardPeriodLabel,
  formatClaimLine,
  formatNftClaimLine,
  describeDigitalDynamixNftReward,
};