const { Network } = require("@flarenetwork/flare-tx-sdk");
const { utils: flarejsUtils } = require("@flarenetwork/flarejs");
const { trimRpcUrl, looksLikePChainRpcUrl, normalizeCChainRpcUrl } = require("./chain");
const log = require("./log");

const HRP = "flare";

function isPAddress(address, hrp = HRP) {
  if (typeof address !== "string") {
    return false;
  }
  const bech = address.startsWith("P-") ? address.slice(2) : address;
  try {
    const [prefix, bytes] = flarejsUtils.parseBech32(bech);
    return prefix === hrp && bytes.length === 20;
  } catch {
    return false;
  }
}

function normalizePAddress(address, hrp = HRP) {
  const bech = address.startsWith("P-") ? address.slice(2) : address;
  return flarejsUtils.formatBech32(hrp, flarejsUtils.parseBech32(bech)[1]);
}

let network = null;

function getFlareNetwork(env = process.env) {
  if (!network) {
    network = Network.FLARE;
    const rpc =
      normalizeCChainRpcUrl(trimRpcUrl(env.FLARE_RPC_URL) || network.rpc, {
        log: false,
      }) || network.rpc;
    network.rpc = rpc;
    const pRpc = trimRpcUrl(env.FLARE_PCHAIN_RPC_URL);
    if (pRpc) {
      const cOrigin = new URL(rpc).origin;
      const pOrigin = new URL(pRpc).origin;
      if (pOrigin !== cOrigin) {
        log.warn(
          "FLARE_PCHAIN_RPC_URL host differs from FLARE_RPC_URL; SDK uses C-chain URL origin for P-chain API calls",
          { cHost: cOrigin, pHost: pOrigin }
        );
      }
      if (!looksLikePChainRpcUrl(pRpc) && looksLikePChainRpcUrl(rpc)) {
        log.warn("FLARE_RPC_URL looks like P-chain; cross-chain balance calls may fail");
      }
    }
  }
  return network;
}

function resetFlareNetworkForTests() {
  network = null;
}

function normalizeStoredPAddress(pAddress) {
  if (!pAddress) {
    return null;
  }
  if (!isPAddress(pAddress, HRP)) {
    throw new Error("Invalid Flare P-chain address (expect flare1… bech32)");
  }
  return normalizePAddress(pAddress, HRP);
}

async function derivePAddress(cAddress, env = process.env) {
  const net = getFlareNetwork(env);
  const publicKey = await net.recoverPublicKey(cAddress);
  if (!publicKey) {
    return null;
  }
  return net.getPAddress(publicKey);
}

module.exports = {
  HRP,
  getFlareNetwork,
  resetFlareNetworkForTests,
  normalizeStoredPAddress,
  derivePAddress,
  isPAddress,
  normalizePAddress,
};