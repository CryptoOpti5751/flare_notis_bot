const DEFAULT_CCHAIN_EXPLORER = "https://flare-explorer.flare.network";
const DEFAULT_PCHAIN_EXPLORER = "https://flare.space/dapp/p-chain-explorer";
const DEFAULT_FASSETS_EXPLORER = "https://flare.space/dapp/fassets-explorer";
const DEFAULT_FASSETS_NETWORK = "flr";

function normalizeTxHash(hash) {
  const value = String(hash || "").trim().toLowerCase();
  if (!/^0x[a-f0-9]{64}$/.test(value)) {
    return null;
  }
  return value;
}

function cChainExplorerBase() {
  return (process.env.FLARE_CCHAIN_EXPLORER_BASE || DEFAULT_CCHAIN_EXPLORER).replace(
    /\/$/,
    ""
  );
}

function pChainExplorerBase() {
  return (process.env.FLARE_PCHAIN_EXPLORER_BASE || DEFAULT_PCHAIN_EXPLORER).replace(
    /\/$/,
    ""
  );
}

function fAssetsExplorerBase() {
  return (process.env.FASSETS_EXPLORER_BASE || DEFAULT_FASSETS_EXPLORER).replace(
    /\/$/,
    ""
  );
}

function fAssetsNetworkQuery() {
  const network = process.env.FASSETS_EXPLORER_NETWORK || DEFAULT_FASSETS_NETWORK;
  return `network=${encodeURIComponent(network)}`;
}

function cChainTxUrl(hash) {
  const normalized = normalizeTxHash(hash);
  if (!normalized) {
    return null;
  }
  return `${cChainExplorerBase()}/tx/${normalized}`;
}

function pChainTxUrl(transactionId) {
  const id = String(transactionId || "").trim();
  if (!id) {
    return null;
  }
  return `${pChainExplorerBase()}/tx/${encodeURIComponent(id)}`;
}

/**
 * @param {string} hash - 0x tx hash
 * @param {"minting"|"redemption"|"type"} kind - flare.space route segment
 */
function fAssetsTxUrl(hash, kind = "type") {
  const normalized = normalizeTxHash(hash);
  if (!normalized) {
    return null;
  }
  const segment = kind === "minting" || kind === "redemption" ? kind : "type";
  return `${fAssetsExplorerBase()}/transactions/${segment}/${normalized}?${fAssetsNetworkQuery()}`;
}

/**
 * Pick explorer URL for a C-chain alert from activity metadata.
 * @param {string} hash
 * @param {{ category?: string, explorerPath?: string }} [activity]
 */
function primaryCChainTxExplorerUrl(hash, activity) {
  const path = activity?.explorerPath;
  if (
    path === "minting" ||
    path === "redemption" ||
    activity?.category === "fasset_mint"
  ) {
    return fAssetsTxUrl(hash, path === "redemption" ? "redemption" : "minting");
  }
  if (activity?.category === "fasset_redeem") {
    return fAssetsTxUrl(hash, "redemption");
  }
  return cChainTxUrl(hash);
}

module.exports = {
  DEFAULT_CCHAIN_EXPLORER,
  DEFAULT_PCHAIN_EXPLORER,
  DEFAULT_FASSETS_EXPLORER,
  cChainTxUrl,
  pChainTxUrl,
  fAssetsTxUrl,
  primaryCChainTxExplorerUrl,
  normalizeTxHash,
};