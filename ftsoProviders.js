const axios = require("axios");
const { ethers } = require("ethers");

const PROVIDER_LIST_URL = "https://flareregistry.com/api/v1/providers";
const CACHE_DURATION_MS = 60 * 60 * 1000;

const DELEGATION_ABI = [
  "function currentProviders() view returns (address[] providers, uint256[] percentages)",
  "function providersAtEpoch(uint256 epoch) view returns (address[] providers, uint256[] percentages)",
];

const WNAT_ABI = [
  "function delegatesOf(address owner) view returns (address[] delegateAddresses, uint256[] bips, uint256 count, uint256 delegationMode)",
];

const WFLR_ADDRESS = "0x1D80c49BbBCd1C0911346656B529DF9E5c2F783d";

let providerNameCache = {
  fetchedAt: 0,
  byAddress: new Map(),
};

function clearFtsoProviderCache() {
  providerNameCache = { fetchedAt: 0, byAddress: new Map() };
}

function shortAddress(address) {
  if (!address || address.length < 10) return address || "unknown";
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

function indexProviderEntry(byAddress, entry) {
  if (!entry?.name) return;
  const candidates = [];
  if (entry.address) candidates.push(entry.address);
  for (const item of entry.addresses || []) {
    if (typeof item === "string") candidates.push(item);
    else if (item?.address) candidates.push(item.address);
  }
  for (const addr of candidates) {
    if (typeof addr === "string" && addr.startsWith("0x")) {
      byAddress.set(addr.toLowerCase(), entry.name);
    }
  }
}

function defaultFetcher(url, config) {
  return axios.get(url, {
    timeout: Number(process.env.HTTP_TIMEOUT_MS || 10_000),
    ...config,
  });
}

async function loadProviderNameMap(fetcher = defaultFetcher) {
  const now = Date.now();
  if (
    providerNameCache.byAddress.size &&
    now - providerNameCache.fetchedAt < CACHE_DURATION_MS
  ) {
    return providerNameCache.byAddress;
  }

  const response = await fetcher(PROVIDER_LIST_URL);
  const payload = response.data ?? response;
  const providers = Array.isArray(payload)
    ? payload
    : payload.providers || [];

  const byAddress = new Map();
  for (const entry of providers) {
    indexProviderEntry(byAddress, entry);
  }

  providerNameCache = { fetchedAt: now, byAddress };
  return byAddress;
}

async function resolveProviderNames(addresses, fetcher = defaultFetcher) {
  if (!addresses?.length) return [];

  let byAddress = new Map();
  try {
    byAddress = await loadProviderNameMap(fetcher);
  } catch (err) {
    console.log("FTSO provider list fetch error:", err.message);
  }

  const names = [];
  const seen = new Set();
  for (const addr of addresses) {
    const key = addr.toLowerCase();
    const name = byAddress.get(key) || shortAddress(addr);
    if (seen.has(name)) continue;
    seen.add(name);
    names.push(name);
  }
  return names;
}

function uniqueAddresses(addresses) {
  const out = [];
  const seen = new Set();
  for (const addr of addresses || []) {
    if (!addr) continue;
    const key = String(addr).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}

/**
 * Read FTSO provider addresses a BlazeSwap (or WFLR-holding) pool is delegated to.
 * Prefers providersAtEpoch for claimed epochs, then currentProviders, then WFLR.delegatesOf.
 */
async function getPoolFtsoProviderAddresses(provider, poolAddress, epochs = []) {
  if (!provider || !poolAddress) return [];

  const pool = new ethers.Contract(poolAddress, DELEGATION_ABI, provider);
  const epochList = [...new Set((epochs || []).map(Number).filter(Number.isFinite))];

  if (epochList.length) {
    const sample =
      epochList.length <= 3
        ? epochList
        : [
            epochList[0],
            epochList[Math.floor(epochList.length / 2)],
            epochList[epochList.length - 1],
          ];
    const collected = [];
    for (const epoch of sample) {
      try {
        const result = await pool.providersAtEpoch(epoch);
        collected.push(...(result.providers || result[0] || []));
      } catch {
        /* pair may not expose historical providers */
      }
    }
    const unique = uniqueAddresses(collected);
    if (unique.length) return unique;
  }

  try {
    const result = await pool.currentProviders();
    const unique = uniqueAddresses(result.providers || result[0] || []);
    if (unique.length) return unique;
  } catch {
    /* not a BlazeSwap delegation pair */
  }

  try {
    const wNat = new ethers.Contract(WFLR_ADDRESS, WNAT_ABI, provider);
    const result = await wNat.delegatesOf(poolAddress);
    return uniqueAddresses(result.delegateAddresses || result[0] || []);
  } catch {
    return [];
  }
}

async function getDelegatedFtsoProviderNames(
  provider,
  poolAddress,
  epochs = [],
  fetcher = defaultFetcher
) {
  const addresses = await getPoolFtsoProviderAddresses(
    provider,
    poolAddress,
    epochs
  );
  return resolveProviderNames(addresses, fetcher);
}

/**
 * Append FTSO provider name(s) to an ftso_reward_claim activity detail.
 */
async function enrichFtsoClaimActivity(activity, { provider, fetcher } = {}) {
  if (!activity || activity.category !== "ftso_reward_claim") {
    return activity;
  }

  const poolAddress = activity.poolAddress;
  if (!provider || !poolAddress) return activity;

  try {
    const names = await getDelegatedFtsoProviderNames(
      provider,
      poolAddress,
      activity.claimedRewardEpochs || [],
      fetcher
    );
    if (!names.length) return activity;

    const label =
      names.length === 1
        ? `Delegated to ${names[0]}`
        : `Delegated to ${names.join(" + ")}`;

    return {
      ...activity,
      ftsoProviders: names,
      detail: activity.detail ? `${activity.detail} · ${label}` : label,
    };
  } catch (err) {
    console.log("FTSO provider enrichment error:", err.message);
    return activity;
  }
}

module.exports = {
  PROVIDER_LIST_URL,
  clearFtsoProviderCache,
  loadProviderNameMap,
  resolveProviderNames,
  getPoolFtsoProviderAddresses,
  getDelegatedFtsoProviderNames,
  enrichFtsoClaimActivity,
  shortAddress,
};
