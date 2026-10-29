const { ethers } = require("ethers");
const flareRouters = require("./flareRouters.json");

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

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
  "0x1249c58b": "Mint NFT",
  "0xa0712d68": "Mint NFT (payable)",
  "0x40c10f19": "Mint ERC20 (not NFT — generic)",
};

const erc721Iface = new ethers.Interface([ERC721_TRANSFER]);
const v2PairIface = new ethers.Interface(UNISWAP_V2_PAIR_EVENTS);
const v3NpmIface = new ethers.Interface(UNISWAP_V3_NPM_EVENTS);

function normalizeAddress(addr) {
  if (!addr) return null;
  return addr.toLowerCase();
}

function getSelector(tx) {
  const data = tx?.data;
  if (!data || data === "0x" || data.length < 10) return null;
  return data.slice(0, 10).toLowerCase();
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
  nft_mint: 15,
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
      if (nft?.name !== "Transfer") continue;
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
    nft_mint: "NFT mint or fuse",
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
    nftMintToWatch: false,
    nftTransferCount: 0,
  };

  for (const log of receipt.logs) {
    try {
      const nft = erc721Iface.parseLog(log);
      if (nft?.name === "Transfer") {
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
  }

  return flags;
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
  const selector = getSelector(tx);
  const selectorLabel = selector ? METHOD_SELECTORS[selector] : null;
  const { flareTarget, nftCollection } = resolveFlareContext({
    tx,
    receipt,
    tokenTransfers,
    watchAddress: watch,
  });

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

  if (
    flags.v2Swap ||
    looksLikeSwap(sent, received) ||
    (selectorLabel && selectorLabel.includes("swap"))
  ) {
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
  lookupFlareContract,
  resolveFlareContext,
  collectRegistryLogMatches,
  findNftMintCollectionMeta,
  finalizeDescription,
  flareContractMap,
};
