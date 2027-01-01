const { ethers } = require("ethers");
const flareRouters = require("./flareRouters.json");
const { describeDigitalDynamixNft } = require("./digitalDynamixNft");
const { describeDigitalDynamixNftReward } = require("./digitalDynamixRewards");
const { describeHpManaWflrReward } = require("./hpManaRewards");
const { describeFlareForwardBondReward } = require("./flareForwardBondRewards");
const { describeFlareSystemRewardClaim } = require("./flareSystemRewards");
const { describeFAssetActivity } = require("./fassetsDescribe");
const { describeFlareCatFxrpReward } = require("./flareCatFxrpReward");
const { describeWflrWrap, describeWflrUnwrap } = require("./wflrWrap");

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
const RNAT_ADDRESS = "0x26d460c3cf931fb2014fa436a49e3af08619810e";
/** Immutable firstMonthStartTs on Flare mainnet RNat. */
const RNAT_FIRST_MONTH_START_TS = 1717675200;
const RNAT_MONTH_SECONDS = 30 * 24 * 60 * 60;

/** Project names from RNat.getProjectsBasicInfo() (Flare mainnet). */
const RNAT_PROJECT_NAMES = {
  0: "SparkDEX",
  1: "BlazeSwap",
  2: "Kinetic",
  3: "Enosys",
  4: "Songbird FAssets",
  5: "FAssets Closed Beta",
  6: "Cyclo",
  7: "Clearpool",
  8: "Flare Labs",
  9: "FAssets Open Beta",
  10: "Flamix",
  11: "Spectra",
  12: "Mystic",
};

const flareContractMap = new Map(
  Object.entries(flareRouters.contracts).map(([addr, meta]) => [
    addr.toLowerCase(),
    meta,
  ])
);

const ERC721_TRANSFER =
  "event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)";

const UNISWAP_V2_PAIR_EVENTS = [
  "event Swap(address indexed sender, uint256 amount0In, uint256 amount1In, uint256 amount0Out, uint256 amount1Out, address indexed to)",
  "event Mint(address indexed sender, uint256 amount0, uint256 amount1)",
  "event Burn(address indexed sender, uint256 amount0, uint256 amount1, address indexed to)",
];

const UNISWAP_V3_NPM_EVENTS = [
  "event IncreaseLiquidity(uint256 indexed tokenId, uint128 liquidity, uint256 amount0, uint256 amount1)",
  "event DecreaseLiquidity(uint256 indexed tokenId, uint128 liquidity, uint256 amount0, uint256 amount1)",
  "event Collect(uint256 indexed tokenId, address recipient, uint256 amount0, uint256 amount1)",
];

const BLAZESWAP_REWARD_EVENTS = [
  "event FtsoRewardsClaimed(address indexed beneficiary, address to, uint256 epoch, uint256 amount, address executor)",
  "event AirdropClaimed(address indexed beneficiary, address to, uint256 month, uint256 amount, address executor)",
];

const RNAT_EVENTS = [
  "event RewardsClaimed(uint256 indexed projectId, uint256 indexed month, address indexed owner, uint128 amount)",
];

const RNAT_FUNCTIONS = [
  "function claimRewards(uint256[] _projectIds, uint256 _month) returns (uint128 _claimedRewardsWei)",
];

/** Common router / aggregator selectors (first 4 bytes of calldata). */
const METHOD_SELECTORS = {
  "0x38ed1739": "Token swap (exact in)",
  "0x8803dbee": "Token swap (exact in, fee-on-transfer)",
  "0x7ff36ab5": "Token swap (FLR → token)",
  "0x18cbafe5": "Token swap (token → FLR)",
  "0x791ac947": "Token swap (exact in, supporting fee)",
  "0x414bf389": "Token swap (V3 single hop)",
  "0xc04b8d59": "Token swap (V3 exact input)",
  "0x472b43f3": "Token swap (V3 exact output)",
  "0xac9650d8": "Multicall (often swap or LP batch)",
  "0x5ae401dc": "Multicall (V3 router)",
  "0x3593564c": "Swap / route (Universal Router style)",
  "0xe8e33700": "Add liquidity",
  "0xf305d719": "Add liquidity (FLR pair)",
  "0xbaa2abde": "Remove liquidity",
  "0x02751cec": "Remove liquidity (FLR pair)",
  "0x2195995c": "Collect LP / position fees",
  "0xfc6f7865": "Collect fees (V3 position)",
  "0x49404b7c": "Claim / collect (pool variant)",
  "0xd2e94182": "Claim FTSO / delegation rewards",
  "0xb83acca4": "Claim FTSO / delegation rewards (executor)",
  "0x67fd33e9": "Claim BlazeSwap airdrops",
  "0x7570b2c1": "Claim BlazeSwap airdrops (executor)",
  "0x0f1d1e31": "Claim rFLR rewards",
  "0x1249c58b": "Mint NFT",
  "0xa0712d68": "Mint NFT (payable)",
  "0x40c10f19": "Mint ERC20 (not NFT — generic)",
  "0x3b4aeab4": "Digital Dynamix base NFT mint",
  "0xe27a92c7": "Digital Dynamix NFT fuse",
  "0xddd5e1b2": "Digital Dynamix NFT reward claim",
  "0x379607f5": "Digital Dynamix NFT reward claim (collection hub)",
  "0x5111530b": "HP/Mana Player NFT rewards claim",
  "0xd0e30db0": "Wrap FLR into WFLR (deposit)",
  "0x2e1a7d4d": "Unwrap wFLR into FLR (withdraw)",
  "0x8e33aba5": "Claim FSP / delegation rewards",
  "0x15f253fb": "Auto-claim FSP rewards",
  "0xb2c12192": "Claim validator staking rewards",
};

const SWAP_SELECTORS = new Set(
  Object.entries(METHOD_SELECTORS)
    .filter(([, label]) => label.startsWith("Token swap") || label.startsWith("Swap /"))
    .map(([selector]) => selector)
);

const FTSO_REWARD_CLAIM_SELECTORS = new Set(["0xd2e94182", "0xb83acca4"]);
const AIRDROP_CLAIM_SELECTORS = new Set(["0x67fd33e9", "0x7570b2c1"]);
const RNAT_CLAIM_SELECTORS = new Set(["0x0f1d1e31"]);

const MULTICALL_IFACE = new ethers.Interface([
  "function multicall(bytes[] data) payable returns (bytes[] results)",
  "function multicall(uint256 deadline, bytes[] data) payable returns (bytes[] results)",
]);

const erc721Iface = new ethers.Interface([ERC721_TRANSFER]);
const v2PairIface = new ethers.Interface(UNISWAP_V2_PAIR_EVENTS);
const v3NpmIface = new ethers.Interface(UNISWAP_V3_NPM_EVENTS);
const blazeRewardIface = new ethers.Interface(BLAZESWAP_REWARD_EVENTS);
const rnatEventIface = new ethers.Interface(RNAT_EVENTS);
const rnatFnIface = new ethers.Interface(RNAT_FUNCTIONS);

function normalizeAddress(addr) {
  if (!addr) return null;
  return addr.toLowerCase();
}

function getSelector(tx) {
  const data = tx?.data;
  if (!data || data === "0x" || data.length < 10) return null;
  return data.slice(0, 10).toLowerCase();
}

/** Top-level selector plus any nested selectors inside multicall payloads. */
function collectCallSelectors(tx) {
  const top = getSelector(tx);
  if (!top) return [];

  const selectors = [top];
  if (top !== "0xac9650d8" && top !== "0x5ae401dc") {
    return selectors;
  }

  try {
    const parsed = MULTICALL_IFACE.parseTransaction({
      data: tx.data,
      value: tx.value ?? 0n,
    });
    const dataArr = parsed?.args?.data;
    if (!Array.isArray(dataArr)) return selectors;
    for (const chunk of dataArr) {
      if (typeof chunk === "string" && chunk.length >= 10) {
        selectors.push(chunk.slice(0, 10).toLowerCase());
      }
    }
  } catch {
    /* not a standard multicall encoding */
  }

  return selectors;
}

function firstMatchingSelectorLabel(selectors) {
  const labels = selectors
    .map((selector) => METHOD_SELECTORS[selector])
    .filter(Boolean);
  if (!labels.length) return null;

  const specific = labels.find(
    (label) => !label.startsWith("Multicall")
  );
  return specific || labels[0];
}

function lookupFlareContract(address) {
  if (!address) return null;
  return flareContractMap.get(address.toLowerCase()) || null;
}

const ROLE_RANK = {
  perps: 10,
  yield: 11,
  leverage: 12,
  lend: 13,
  vault: 14,
  nft_fuse: 14,
  nft_mint: 15,
  nft_traits: 16,
  ftso_reward_claim: 17,
  airdrop_claim: 18,
  rflr_reward_claim: 16,
  hp_mana_reward_claim: 16,
  flareforward_bond_reward_claim: 16,
  flarecat_fxrp_reward: 16,
  wflr_wrap: 18,
  wflr_unwrap: 18,
  dd_nft_reward_claim: 16,
  fsp_reward_claim: 15,
  validator_staking_reward_claim: 15,
  swap: 20,
  add_liquidity: 21,
  remove_liquidity: 22,
  fee_claim: 23,
  pool: 50,
  token: 100,
};

function scoreFlareMeta(meta) {
  if (!meta) return Number.MAX_SAFE_INTEGER;
  let score = Number.MAX_SAFE_INTEGER;
  for (const role of meta.roles || []) {
    score = Math.min(score, ROLE_RANK[role] ?? 40);
  }
  const name = (meta.name || "").toLowerCase();
  if (name.includes("payment hub")) score += 3;
  if (name.includes("dynmx token")) score += 5;
  return score;
}

function collectRegistryLogMatches(receipt, tokenTransfers) {
  const addresses = new Set();
  for (const log of receipt?.logs || []) {
    if (log.address) addresses.add(log.address.toLowerCase());
  }
  for (const t of tokenTransfers || []) {
    if (t.contract) addresses.add(t.contract.toLowerCase());
  }

  const matches = [];
  for (const address of addresses) {
    const meta = lookupFlareContract(address);
    if (meta) {
      matches.push({ address, ...meta });
    }
  }

  matches.sort(
    (a, b) => scoreFlareMeta(a) - scoreFlareMeta(b) || a.name.localeCompare(b.name)
  );
  return matches;
}

function pickBestFlareTarget(tx, txTarget, logMatches) {
  let best = null;
  let bestScore = Number.MAX_SAFE_INTEGER;

  if (txTarget) {
    best = { address: normalizeAddress(tx.to), ...txTarget };
    bestScore = scoreFlareMeta(txTarget);
  }

  for (const match of logMatches) {
    const score = scoreFlareMeta(match);
    if (!best || score < bestScore) {
      best = match;
      bestScore = score;
    }
  }

  return best;
}

/** NFT collection contract that minted to the watched wallet (from receipt logs). */
function findNftMintCollectionMeta(receipt, watchAddress) {
  const watch = normalizeAddress(watchAddress);
  for (const log of receipt?.logs || []) {
    try {
      const nft = erc721Iface.parseLog(log);
      if (nft?.name !== "Transfer" || log.topics?.length !== 4) continue;
      const from = normalizeAddress(nft.args.from);
      const to = normalizeAddress(nft.args.to);
      if (from !== ZERO_ADDRESS || to !== watch) continue;
      const meta = lookupFlareContract(log.address);
      if (meta) return { address: log.address.toLowerCase(), ...meta };
    } catch {
      /* not ERC-721 Transfer */
    }
  }
  return null;
}

/**
 * Resolve protocol metadata from tx.to and receipt log emitters.
 * @returns {{ flareTarget: object|null, logMatches: object[], nftCollection: object|null }}
 */
function resolveFlareContext({ tx, receipt, tokenTransfers, watchAddress }) {
  const txTarget = lookupFlareContract(tx.to);
  const logMatches = collectRegistryLogMatches(receipt, tokenTransfers);
  const nftCollection = findNftMintCollectionMeta(receipt, watchAddress);
  const flareTarget = pickBestFlareTarget(tx, txTarget, logMatches);

  return { flareTarget, logMatches, nftCollection };
}

function nftCollectionDetail(nftCollection, flags) {
  if (!nftCollection?.name) return undefined;
  let detail = nftCollection.name;
  if (flags.nftTransferCount > 1) {
    detail += ` — ${flags.nftTransferCount} NFT transfers in tx`;
  }
  return detail;
}

function withProtocol(base, flareTarget) {
  if (!flareTarget?.protocol) return base;
  return {
    ...base,
    protocol: flareTarget.protocol,
    summary: `${base.summary} (${flareTarget.protocol})`,
  };
}

/** Upgrade generic labels when tx hits a known Flare protocol contract. */
function finalizeDescription(base, flareTarget) {
  let result = withProtocol(base, flareTarget);
  if (!flareTarget?.roles?.length) return result;

  const generic = new Set([
    "contract_call",
    "token_transfer",
    "unknown",
    "native_transfer",
  ]);
  if (!generic.has(result.category)) return result;

  const roleLabels = {
    lend: "Lending / borrow",
    vault: "Vault deposit or withdraw",
    leverage: "Leverage position",
    yield: "Yield trade or LP",
    perps: "Perpetuals trade or LP",
    nft_mint: "NFT mint",
    nft_fuse: "NFT fuse",
    nft_traits: "NFT trait transfer",
    hp_mana_reward_claim: "HP/Mana Player NFT rewards claim",
  };

  for (const role of flareTarget.roles) {
    if (roleLabels[role]) {
      return {
        ...result,
        category: role,
        summary: `${roleLabels[role]} (${flareTarget.protocol})`,
      };
    }
  }

  return result;
}

function netTokenFlows(tokenTransfers, watchAddress) {
  const sent = [];
  const received = [];

  for (const t of tokenTransfers) {
    if (t.from === watchAddress) sent.push(t);
    if (t.to === watchAddress) received.push(t);
  }

  return { sent, received };
}

function looksLikeSwap(sent, received) {
  if (!sent.length || !received.length) return false;

  const sentKeys = new Set(sent.map((t) => `${t.contract || t.symbol}:${t.symbol}`));
  const receivedKeys = new Set(
    received.map((t) => `${t.contract || t.symbol}:${t.symbol}`)
  );

  for (const key of sentKeys) {
    if (receivedKeys.has(key)) continue;
    for (const rKey of receivedKeys) {
      if (rKey !== key) return true;
    }
  }

  return false;
}

function parseLogs(receipt, watchAddress) {
  const flags = {
    v2Swap: false,
    v2Mint: false,
    v2Burn: false,
    v3IncreaseLiquidity: false,
    v3DecreaseLiquidity: false,
    v3Collect: false,
    ftsoRewardsClaimed: false,
    airdropClaimed: false,
    claimedRewardEpochs: [],
    rflrRewardsClaimed: false,
    claimedRflrProjectIds: [],
    claimedRflrMonths: [],
    nftMintToWatch: false,
    nftTransferCount: 0,
  };

  for (const log of receipt.logs) {
    try {
      const nft = erc721Iface.parseLog(log);
      if (nft?.name === "Transfer" && log.topics?.length === 4) {
        flags.nftTransferCount += 1;
        const from = normalizeAddress(nft.args.from);
        const to = normalizeAddress(nft.args.to);
        if (from === ZERO_ADDRESS && to === watchAddress) {
          flags.nftMintToWatch = true;
        }
      }
    } catch {
      /* not ERC-721 Transfer */
    }

    try {
      const v2 = v2PairIface.parseLog(log);
      if (v2?.name === "Swap") {
        const sender = normalizeAddress(v2.args.sender);
        const to = normalizeAddress(v2.args.to);
        if (sender === watchAddress || to === watchAddress) {
          flags.v2Swap = true;
        }
      }
      if (v2?.name === "Mint") {
        flags.v2Mint = true;
      }
      if (v2?.name === "Burn") {
        flags.v2Burn = true;
      }
    } catch {
      /* not V2 pair log */
    }

    try {
      const v3 = v3NpmIface.parseLog(log);
      if (v3?.name === "IncreaseLiquidity") flags.v3IncreaseLiquidity = true;
      if (v3?.name === "DecreaseLiquidity") flags.v3DecreaseLiquidity = true;
      if (v3?.name === "Collect") flags.v3Collect = true;
    } catch {
      /* not V3 NPM log */
    }

    try {
      const reward = blazeRewardIface.parseLog(log);
      if (reward?.name === "FtsoRewardsClaimed") {
        const beneficiary = normalizeAddress(reward.args.beneficiary);
        const to = normalizeAddress(reward.args.to);
        if (beneficiary === watchAddress || to === watchAddress) {
          flags.ftsoRewardsClaimed = true;
          flags.claimedRewardEpochs.push(Number(reward.args.epoch));
        }
      }
      if (reward?.name === "AirdropClaimed") {
        const beneficiary = normalizeAddress(reward.args.beneficiary);
        const to = normalizeAddress(reward.args.to);
        if (beneficiary === watchAddress || to === watchAddress) {
          flags.airdropClaimed = true;
        }
      }
    } catch {
      /* not BlazeSwap reward log */
    }

    try {
      const rflr = rnatEventIface.parseLog(log);
      if (rflr?.name === "RewardsClaimed") {
        const owner = normalizeAddress(rflr.args.owner);
        if (owner === watchAddress) {
          flags.rflrRewardsClaimed = true;
          flags.claimedRflrProjectIds.push(Number(rflr.args.projectId));
          flags.claimedRflrMonths.push(Number(rflr.args.month));
        }
      }
    } catch {
      /* not RNat RewardsClaimed log */
    }
  }

  return flags;
}

function formatRnatMonth(monthIndex) {
  const startMs =
    (RNAT_FIRST_MONTH_START_TS + Number(monthIndex) * RNAT_MONTH_SECONDS) *
    1000;
  return new Date(startMs).toLocaleString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function parseRnatClaimCalldata(tx) {
  const selector = getSelector(tx);
  if (!selector || !RNAT_CLAIM_SELECTORS.has(selector)) {
    return null;
  }

  try {
    const parsed = rnatFnIface.parseTransaction({
      data: tx.data,
      value: tx.value ?? 0n,
    });
    if (parsed?.name !== "claimRewards") return null;
    return {
      projectIds: parsed.args._projectIds.map((id) => Number(id)),
      month: Number(parsed.args._month),
    };
  } catch {
    return null;
  }
}

function uniqueSortedNumbers(values) {
  return [...new Set(values.map(Number).filter((n) => Number.isFinite(n)))].sort(
    (a, b) => a - b
  );
}

function rflrClaimDetail({ projectIds, months }) {
  const parts = [];
  const ids = uniqueSortedNumbers(projectIds || []);
  if (ids.length) {
    const labeled = ids.map((id) => {
      const name = RNAT_PROJECT_NAMES[id];
      return name ? `${name} (ID ${id})` : `ID ${id}`;
    });
    parts.push(`Project: ${labeled.join(", ")}`);
  }

  const monthIndexes = uniqueSortedNumbers(months || []);
  if (monthIndexes.length === 1) {
    parts.push(`Month: ${formatRnatMonth(monthIndexes[0])}`);
  } else if (monthIndexes.length > 1) {
    parts.push(
      `Months: ${monthIndexes.map((m) => formatRnatMonth(m)).join(", ")}`
    );
  }

  return parts.length ? parts.join("\n") : undefined;
}

function receivedRflrMint(received) {
  return received.some(
    (t) =>
      t.symbol === "rFLR" &&
      t.from === ZERO_ADDRESS &&
      (!t.contract || t.contract === RNAT_ADDRESS)
  );
}

function blazePoolDetail(flareTarget, received) {
  const parts = [];
  if (flareTarget?.name) {
    parts.push(flareTarget.name.replace(/^BlazeSwap\s+/i, ""));
  }
  if (received?.length) {
    const got = received.map((t) => `${t.amount} ${t.symbol}`).join(", ");
    parts.push(`Received ${got}`);
  }
  return parts.length ? parts.join(" — ") : undefined;
}

/**
 * Infer a human-readable activity label for a watched wallet transaction.
 *
 * @param {object} params
 * @param {import('ethers').TransactionResponse} params.tx
 * @param {import('ethers').TransactionReceipt} params.receipt
 * @param {string} params.watchAddress lowercased 0x address
 * @param {Array<{symbol:string, amount:string, from:string, to:string, contract?:string}>} params.tokenTransfers
 * @returns {{ category: string, summary: string, detail?: string }}
 */
function describeTransaction({ tx, receipt, watchAddress, tokenTransfers }) {
  const watch = normalizeAddress(watchAddress);
  const flags = parseLogs(receipt, watch);
  const { sent, received } = netTokenFlows(tokenTransfers, watch);
  const selectors = collectCallSelectors(tx);
  const selectorLabel = firstMatchingSelectorLabel(selectors);
  const hasFtsoClaimSelector = selectors.some((s) =>
    FTSO_REWARD_CLAIM_SELECTORS.has(s)
  );
  const hasAirdropClaimSelector = selectors.some((s) =>
    AIRDROP_CLAIM_SELECTORS.has(s)
  );
  const hasRnatClaimSelector = selectors.some((s) =>
    RNAT_CLAIM_SELECTORS.has(s)
  );
  const hasSwapSelector = selectors.some((s) => SWAP_SELECTORS.has(s));
  const rnatCall = parseRnatClaimCalldata(tx);
  const { flareTarget, nftCollection } = resolveFlareContext({
    tx,
    receipt,
    tokenTransfers,
    watchAddress: watch,
  });

  const ddNft = describeDigitalDynamixNft({
    tx,
    receipt,
    watchAddress: watch,
    selectors,
    flags,
    nftCollection,
    flareTarget,
  });
  if (ddNft) {
    return finalizeDescription(ddNft, flareTarget);
  }

  const ddNftReward = describeDigitalDynamixNftReward({
    tx,
    receipt,
    watchAddress: watch,
    tokenTransfers,
  });
  if (ddNftReward) {
    return ddNftReward;
  }

  const hpManaReward = describeHpManaWflrReward({
    tx,
    selectors,
    watchAddress: watch,
    tokenTransfers,
  });
  if (hpManaReward) {
    return { ...hpManaReward, protocol: "HP/Mana" };
  }

  const flareForwardBond = describeFlareForwardBondReward({
    tx,
    selectors,
    watchAddress: watch,
    tokenTransfers,
  });
  if (flareForwardBond) {
    return flareForwardBond;
  }

  const flareSystemReward = describeFlareSystemRewardClaim({
    tx,
    receipt,
    watchAddress: watch,
    selectors,
    tokenTransfers,
  });
  if (flareSystemReward) {
    return flareSystemReward;
  }

  const flareCatFxrp = describeFlareCatFxrpReward({
    watchAddress: watch,
    tokenTransfers,
  });
  if (flareCatFxrp) {
    return flareCatFxrp;
  }

  const fassetActivity = describeFAssetActivity({
    tx,
    receipt,
    watchAddress: watch,
    tokenTransfers,
  });
  if (fassetActivity) {
    return fassetActivity;
  }

  if (flags.nftMintToWatch) {
    const detail =
      nftCollectionDetail(nftCollection, flags) ||
      nftCollectionDetail(
        flareTarget?.roles?.includes("nft_mint") ? flareTarget : null,
        flags
      );
    return finalizeDescription(
      {
        category: "nft_mint",
        summary: "NFT mint",
        detail,
      },
      flareTarget
    );
  }

  if (
    flags.rflrRewardsClaimed ||
    hasRnatClaimSelector ||
    receivedRflrMint(received)
  ) {
    const projectIds = flags.claimedRflrProjectIds.length
      ? flags.claimedRflrProjectIds
      : rnatCall?.projectIds || [];
    const months = flags.claimedRflrMonths.length
      ? flags.claimedRflrMonths
      : rnatCall?.month != null
        ? [rnatCall.month]
        : [];
    return {
      category: "rflr_reward_claim",
      summary: "rFLR rewards claim",
      detail: rflrClaimDetail({ projectIds, months }),
      protocol: "Flare",
    };
  }

  if (flags.ftsoRewardsClaimed || hasFtsoClaimSelector) {
    let detail = blazePoolDetail(flareTarget, received);
    if (flags.claimedRewardEpochs.length) {
      const epochs = flags.claimedRewardEpochs;
      const epochLabel =
        epochs.length === 1
          ? `epoch ${epochs[0]}`
          : `epochs ${Math.min(...epochs)}–${Math.max(...epochs)}`;
      detail = detail ? `${detail} (${epochLabel})` : epochLabel;
    }
    return finalizeDescription(
      {
        category: "ftso_reward_claim",
        summary: "Claim wFLR delegation rewards",
        detail,
        claimedRewardEpochs: flags.claimedRewardEpochs,
        poolAddress:
          flareTarget?.address || normalizeAddress(tx.to) || undefined,
      },
      flareTarget
    );
  }

  if (flags.airdropClaimed || hasAirdropClaimSelector) {
    return finalizeDescription(
      {
        category: "airdrop_claim",
        summary: "Claim BlazeSwap airdrop",
        detail: blazePoolDetail(flareTarget, received),
      },
      flareTarget
    );
  }

  if (
    flags.v3Collect ||
    selectorLabel?.includes("Collect") ||
    selectorLabel?.includes("fees")
  ) {
    return finalizeDescription(
      {
        category: "fee_claim",
        summary: "Liquidity fee claim",
      },
      flareTarget
    );
  }

  if (
    flags.v3DecreaseLiquidity ||
    flags.v2Burn ||
    selectorLabel === "Remove liquidity" ||
    selectorLabel?.startsWith("Remove liquidity")
  ) {
    return finalizeDescription(
      {
        category: "remove_liquidity",
        summary: "Remove liquidity from pool",
      },
      flareTarget
    );
  }

  if (
    flags.v3IncreaseLiquidity ||
    flags.v2Mint ||
    selectorLabel === "Add liquidity" ||
    selectorLabel?.startsWith("Add liquidity")
  ) {
    return finalizeDescription(
      {
        category: "add_liquidity",
        summary: "Add liquidity to pool",
      },
      flareTarget
    );
  }

  const wflrWrap = describeWflrWrap({
    tx,
    selectors,
    watchAddress: watch,
    tokenTransfers,
  });
  if (wflrWrap) {
    return wflrWrap;
  }

  const wflrUnwrap = describeWflrUnwrap({
    tx,
    selectors,
    watchAddress: watch,
    tokenTransfers,
  });
  if (wflrUnwrap) {
    return wflrUnwrap;
  }

  if (flags.v2Swap || looksLikeSwap(sent, received) || hasSwapSelector) {
    const paid = sent.map((t) => `${t.amount} ${t.symbol}`).join(", ");
    const got = received.map((t) => `${t.amount} ${t.symbol}`).join(", ");
    let detail;
    if (paid && got) detail = `Swapped ${paid} → ${got}`;
    else if (paid) detail = `Paid ${paid}`;
    else if (got) detail = `Received ${got}`;

    return finalizeDescription(
      {
        category: "swap",
        summary: "Token swap",
        detail,
      },
      flareTarget
    );
  }

  if (tokenTransfers.length === 1 && tokenTransfers[0].symbol === "FLR") {
    const direction = tokenTransfers[0].to === watch ? "Received" : "Sent";
    return finalizeDescription(
      {
        category: "native_transfer",
        summary: `${direction} native FLR`,
      },
      flareTarget
    );
  }

  if (tokenTransfers.length >= 1) {
    return finalizeDescription(
      {
        category: "token_transfer",
        summary: "Token transfer",
      },
      flareTarget
    );
  }

  if (tx.to && tx.data && tx.data !== "0x") {
    return finalizeDescription(
      {
        category: "contract_call",
        summary: selectorLabel || flareTarget?.name || "Contract interaction",
      },
      flareTarget
    );
  }

  return finalizeDescription(
    {
      category: "unknown",
      summary: "Transaction",
    },
    flareTarget
  );
}

module.exports = {
  describeTransaction,
  METHOD_SELECTORS,
  getSelector,
  collectCallSelectors,
  lookupFlareContract,
  resolveFlareContext,
  collectRegistryLogMatches,
  findNftMintCollectionMeta,
  finalizeDescription,
  flareContractMap,
  formatRnatMonth,
  parseRnatClaimCalldata,
  rflrClaimDetail,
  RNAT_ADDRESS,
  RNAT_PROJECT_NAMES,
};
