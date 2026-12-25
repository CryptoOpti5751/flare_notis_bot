const { ethers } = require("ethers");
const flareRouters = require("./flareRouters.json");

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
const DD_PROTOCOL = "Digital Dynamix";

/** Observed on Borg base mint txs (Flare mainnet). */
const DD_BASE_MINT_SELECTOR = "0x3b4aeab4";
/** Observed on Digital Dynamix fuse hub txs (Flare mainnet). */
const DD_FUSE_SELECTOR = "0xe27a92c7";

const ddContractMap = new Map(
  Object.entries(flareRouters.contracts).map(([addr, meta]) => [
    addr.toLowerCase(),
    meta,
  ])
);

const erc1155Iface = new ethers.Interface([
  "event TransferSingle(address indexed operator, address indexed from, address indexed to, uint256 id, uint256 value)",
  "event TransferBatch(address indexed operator, address indexed from, address indexed to, uint256[] ids, uint256[] values)",
]);

function normalizeAddress(addr) {
  if (!addr) return null;
  return addr.toLowerCase();
}

function lookupDdContract(address) {
  if (!address) return null;
  const meta = ddContractMap.get(address.toLowerCase());
  if (meta?.protocol !== DD_PROTOCOL) return null;
  return meta;
}

function isDdTraitMeta(meta) {
  if (!meta || meta.protocol !== DD_PROTOCOL) return false;
  if (meta.roles?.includes("nft_traits")) return true;
  return /traits?/i.test(meta.name || "");
}

function parseDdTraitFuses(receipt, watchAddress) {
  const watch = normalizeAddress(watchAddress);
  let traitContract = null;
  let fusedTraitCount = 0;

  for (const log of receipt?.logs || []) {
    try {
      const evt = erc1155Iface.parseLog(log);
      const from = normalizeAddress(evt.args.from);
      const to = normalizeAddress(evt.args.to);
      if (from !== watch || to !== ZERO_ADDRESS) continue;

      const meta = lookupDdContract(log.address);
      if (!isDdTraitMeta(meta)) continue;

      traitContract = { address: log.address.toLowerCase(), ...meta };
      if (evt.name === "TransferBatch") {
        fusedTraitCount += evt.args.ids.length;
      } else {
        fusedTraitCount += 1;
      }
    } catch {
      /* not ERC-1155 */
    }
  }

  return { traitContract, fusedTraitCount };
}

function nftCollectionDetail(nftCollection, extraCount) {
  if (!nftCollection?.name) return undefined;
  let detail = nftCollection.name;
  if (extraCount > 1) {
    detail += ` — ${extraCount} NFT transfers in tx`;
  }
  return detail;
}

function fuseDetail(traitContract, fusedTraitCount) {
  if (!traitContract?.name) return undefined;
  if (fusedTraitCount > 1) {
    return `${traitContract.name} — fused ${fusedTraitCount} traits`;
  }
  if (fusedTraitCount === 1) {
    return `${traitContract.name} — fused 1 trait`;
  }
  return traitContract.name;
}

/**
 * @returns {{ category: string, summary: string, detail?: string, protocol: string } | null}
 */
function describeDigitalDynamixNft({
  tx,
  receipt,
  watchAddress,
  selectors,
  flags,
  nftCollection,
  flareTarget,
}) {
  const watch = normalizeAddress(watchAddress);
  const txTargetMeta = lookupDdContract(tx?.to);
  const { traitContract, fusedTraitCount } = parseDdTraitFuses(receipt, watch);

  const hasFuseSelector = selectors?.includes(DD_FUSE_SELECTOR);
  const hasMintSelector = selectors?.includes(DD_BASE_MINT_SELECTOR);
  const txToFuseHub = txTargetMeta?.roles?.includes("nft_fuse");
  const isFuse =
    traitContract != null || hasFuseSelector || txToFuseHub;

  if (isFuse) {
    return {
      category: "nft_fuse",
      summary: "NFT fuse",
      detail: fuseDetail(traitContract, fusedTraitCount),
      protocol: DD_PROTOCOL,
    };
  }

  if (!flags?.nftMintToWatch) {
    return null;
  }

  const ddMintViaLog = nftCollection?.protocol === DD_PROTOCOL;
  const ddMintViaTarget =
    txTargetMeta?.roles?.includes("nft_mint") && !txTargetMeta?.roles?.includes("nft_fuse");
  const ddMintViaSelector = hasMintSelector && txTargetMeta != null;

  if (!ddMintViaLog && !ddMintViaTarget && !ddMintViaSelector) {
    return null;
  }

  const detail =
    nftCollectionDetail(nftCollection, flags.nftTransferCount) ||
    (ddMintViaTarget ? txTargetMeta.name : undefined);

  return {
    category: "nft_mint",
    summary: "NFT mint",
    detail,
    protocol: DD_PROTOCOL,
  };
}

module.exports = {
  DD_BASE_MINT_SELECTOR,
  DD_FUSE_SELECTOR,
  describeDigitalDynamixNft,
  parseDdTraitFuses,
  lookupDdContract,
  isDdTraitMeta,
};