const axios = require("axios");
const { ethers } = require("ethers");
const log = require("./log");
const { sleep } = require("./util");
const { DEFAULT_CURRENCY, normalizeCurrency } = require("./currency");

const priceCache = {};
const fxCache = {};
const CACHE_DURATION = 60 * 1000;
const FX_CACHE_DURATION = 5 * 60 * 1000;
const GECKO_TERMINAL_NETWORK = "flare";
const GECKO_ACCEPT = "application/json;version=20230302";

/** Wrapped FLR — used as the USD proxy for vested rFLR. */
const WFLR_ADDRESS = "0x1d80c49bbbcd1c0911346656b529df9e5c2f783d";
/** RNat / rFLR — no direct market feed; priced via wFLR. */
const RNAT_ADDRESS = "0x26d460c3cf931fb2014fa436a49e3af08619810e";
/** Canonical FXRP. Priced from the XRP/USD FTSO feed. */
const FXRP_ADDRESS = "0xad552a648c74d49e10027ab8a618a3ad4901c5be";

const FLARE_CONTRACT_REGISTRY = "0xaD67FE66660Fb8dFE9d6b1b4240d8650e30F6019";
const FLR_USD_FEED = "0x01464c522f55534400000000000000000000000000";
const XRP_USD_FEED = "0x015852502f55534400000000000000000000000000";

const REGISTRY_ABI = [
  "function getContractAddressByName(string _name) view returns (address)",
];
const FTSO_ABI = [
  "function getFeedById(bytes21 _feedId) view returns (uint256 value, int8 decimals, uint64 timestamp)",
];

const RFLR_PRICE_NOTE = "rFLR price estimated using wFLR price";

const FEED_BY_ADDRESS = {
  [WFLR_ADDRESS]: { feedId: FLR_USD_FEED, name: "FLR/USD" },
  [FXRP_ADDRESS]: { feedId: XRP_USD_FEED, name: "XRP/USD" },
};

const sourceHealth = {
  ftso: { ok: null, checkedAt: null, error: null },
  coingecko: { ok: null, checkedAt: null, error: null },
  dex: { ok: null, checkedAt: null, error: null },
};

let ftsoReaderOverride = null;
let sleepFn = sleep;

function httpTimeout() {
  return Number(process.env.HTTP_TIMEOUT_MS || 10_000);
}

function noteSource(source, ok, error) {
  sourceHealth[source] = {
    ok,
    checkedAt: Date.now(),
    error: error ? String(error).slice(0, 200) : null,
  };
}

/** Short tag kept for tests and /health summaries. */
function sourceLabel(source) {
  if (source === "ftso") return "FTSO";
  if (source === "dex") return "DEX";
  if (source === "coingecko") return "CG";
  return null;
}

/** User-facing attribution in alert footers. */
function priceSourceAttribution(source) {
  if (source === "ftso") {
    return "Price data by Flare FTSO";
  }
  if (source === "coingecko" || source === "dex") {
    return "Powered by CoinGecko API";
  }
  return null;
}

function priceCacheKey(resolved, currency) {
  const base = resolved.isNative ? "flare-native" : resolved.address?.toLowerCase();
  if (!base) {
    return null;
  }
  const code = normalizeCurrency(currency) || DEFAULT_CURRENCY;
  return `${base}:${code}`;
}

async function usdToCurrencyFactor(currency) {
  const code = normalizeCurrency(currency) || DEFAULT_CURRENCY;
  if (code === DEFAULT_CURRENCY) {
    return 1;
  }
  const cached = fxCache[code];
  if (cached && Date.now() - cached.timestamp < FX_CACHE_DURATION) {
    return cached.factor;
  }
  try {
    const response = await httpGet("https://api.coingecko.com/api/v3/simple/price", {
      params: {
        ids: "tether",
        vs_currencies: `${DEFAULT_CURRENCY},${code}`,
      },
    });
    const usd = response.data?.tether?.[DEFAULT_CURRENCY];
    const target = response.data?.tether?.[code];
    if (!Number.isFinite(usd) || !Number.isFinite(target) || usd <= 0) {
      return null;
    }
    const factor = target / usd;
    if (!Number.isFinite(factor) || factor <= 0) {
      return null;
    }
    fxCache[code] = { factor, timestamp: Date.now() };
    return factor;
  } catch (err) {
    log.warn("fx rate fetch failed", { currency: code, error: err.message });
    return null;
  }
}

async function convertUsdPrice(usdPrice, currency) {
  if (usdPrice == null || !Number.isFinite(usdPrice)) {
    return null;
  }
  const code = normalizeCurrency(currency) || DEFAULT_CURRENCY;
  if (code === DEFAULT_CURRENCY) {
    return usdPrice;
  }
  const factor = await usdToCurrencyFactor(code);
  if (factor == null) {
    return null;
  }
  return usdPrice * factor;
}

function isRflrContract(contractAddress) {
  return (
    typeof contractAddress === "string" &&
    contractAddress.toLowerCase() === RNAT_ADDRESS
  );
}

/**
 * rFLR has no liquid market price; map its contract to wFLR for feeds.
 * @returns {{ address: string|null, isNative: boolean, estimatedFromWflr: boolean }}
 */
function resolvePriceRequest(contractAddress, isNative = false) {
  if (isNative) {
    return { address: null, isNative: true, estimatedFromWflr: false };
  }
  if (isRflrContract(contractAddress)) {
    return {
      address: WFLR_ADDRESS,
      isNative: false,
      estimatedFromWflr: true,
    };
  }
  return {
    address: contractAddress ? contractAddress.toLowerCase() : null,
    isNative: false,
    estimatedFromWflr: false,
  };
}

function feedForRequest(resolved) {
  if (resolved.isNative) {
    return { feedId: FLR_USD_FEED, name: "FLR/USD" };
  }
  if (!resolved.address) {
    return null;
  }
  return FEED_BY_ADDRESS[resolved.address.toLowerCase()] || null;
}

function isRateLimit(err) {
  return Number(err?.response?.status) === 429;
}

function retryAfterMs(err, attempt) {
  const header = err?.response?.headers?.["retry-after"];
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return seconds * 1000;
  }
  return 2000 * (attempt + 1);
}

async function httpGet(url, config = {}, attempt = 0) {
  try {
    return await axios.get(url, {
      timeout: httpTimeout(),
      ...config,
    });
  } catch (err) {
    if (isRateLimit(err) && attempt < 2) {
      const wait = retryAfterMs(err, attempt);
      log.warn("price http 429, backing off", { waitMs: wait });
      await sleepFn(wait);
      return httpGet(url, config, attempt + 1);
    }
    throw err;
  }
}

async function defaultFtsoReader(feedId) {
  if (!process.env.FLARE_RPC_URL) {
    return null;
  }
  const { getProvider } = require("./chain");
  const provider = getProvider();
  const registry = new ethers.Contract(
    FLARE_CONTRACT_REGISTRY,
    REGISTRY_ABI,
    provider
  );
  const ftsoAddress = await registry.getContractAddressByName("FtsoV2");
  if (!ftsoAddress || ftsoAddress === ethers.ZeroAddress) {
    return null;
  }
  const ftso = new ethers.Contract(ftsoAddress, FTSO_ABI, provider);
  const result = await ftso.getFeedById(feedId);
  const value = result.value ?? result[0];
  const decimals = Number(result.decimals ?? result[1]);
  if (!Number.isFinite(decimals)) {
    return null;
  }
  const price =
    decimals >= 0
      ? Number(ethers.formatUnits(value, decimals))
      : Number(value) * 10 ** -decimals;
  if (!Number.isFinite(price) || price <= 0) {
    return null;
  }
  return { price, ftsoAddress: String(ftsoAddress) };
}

async function readFtso(feedId) {
  const reader = ftsoReaderOverride || defaultFtsoReader;
  return reader(feedId);
}

async function fetchCoinGeckoPrice(contractAddress, isNative, currency = DEFAULT_CURRENCY) {
  const vs = normalizeCurrency(currency) || DEFAULT_CURRENCY;
  if (isNative) {
    const response = await httpGet("https://api.coingecko.com/api/v3/simple/price", {
      params: {
        ids: "flare-networks",
        vs_currencies: vs,
      },
    });
    return response.data["flare-networks"]?.[vs] ?? null;
  }

  const response = await httpGet(
    "https://api.coingecko.com/api/v3/simple/token_price/flare-network",
    {
      params: {
        contract_addresses: contractAddress,
        vs_currencies: vs,
      },
    }
  );

  return response.data[contractAddress.toLowerCase()]?.[vs] ?? null;
}

function chunk(items, size) {
  const out = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

function parseGeckoRow(row) {
  const raw = row?.attributes?.price_usd;
  if (raw == null || raw === "") {
    return null;
  }
  const price = parseFloat(raw);
  return Number.isFinite(price) ? price : null;
}

/**
 * Batch GeckoTerminal prices. Addresses are comma-joined on /tokens/multi (max 30).
 * @returns {Promise<Map<string, number>>}
 */
async function fetchGeckoTerminalPrices(addresses) {
  const list = [
    ...new Set(
      (addresses || [])
        .filter((address) => typeof address === "string" && address)
        .map((address) => address.toLowerCase())
    ),
  ];
  const result = new Map();
  for (const group of chunk(list, 30)) {
    const url = `https://api.geckoterminal.com/api/v2/networks/${GECKO_TERMINAL_NETWORK}/tokens/multi/${group.join(",")}`;
    const response = await httpGet(url, {
      headers: { Accept: GECKO_ACCEPT },
    });
    const rows = response.data?.data;
    const arr = Array.isArray(rows) ? rows : rows ? [rows] : [];
    for (const row of arr) {
      const price = parseGeckoRow(row);
      if (price == null) {
        continue;
      }
      const addr = row?.attributes?.address?.toLowerCase();
      if (addr) {
        result.set(addr, price);
      } else if (group.length === 1) {
        result.set(group[0], price);
      }
    }
  }
  return result;
}

async function fetchGeckoTerminalPrice(contractAddress) {
  const prices = await fetchGeckoTerminalPrices([contractAddress]);
  return prices.get(contractAddress.toLowerCase()) ?? null;
}

function decorate(price, resolved, source, currency = DEFAULT_CURRENCY) {
  const code = normalizeCurrency(currency) || DEFAULT_CURRENCY;
  return {
    price: price ?? null,
    currency: code,
    estimatedFromWflr: Boolean(price && resolved.estimatedFromWflr),
    source: price ? source : null,
    sourceLabel: price ? sourceLabel(source) : null,
    sourceAttribution: price ? priceSourceAttribution(source) : null,
  };
}

function remember(key, price, source) {
  priceCache[key] = {
    price,
    source,
    timestamp: Date.now(),
  };
}

async function applyUsdDenominatedPrice(usdPrice, resolved, source, currency) {
  const converted = await convertUsdPrice(usdPrice, currency);
  if (converted == null) {
    return decorate(null, resolved, null, currency);
  }
  return decorate(converted, resolved, source, currency);
}

async function getTokenPriceInfo(
  contractAddress,
  isNative = false,
  currency = DEFAULT_CURRENCY
) {
  try {
    const resolved = resolvePriceRequest(contractAddress, isNative);
    const key = priceCacheKey(resolved, currency);
    if (!key) {
      return decorate(null, resolved, null, currency);
    }

    const cached = priceCache[key];
    if (cached && Date.now() - cached.timestamp < CACHE_DURATION) {
      return decorate(cached.price, resolved, cached.source, currency);
    }

    const feed = feedForRequest(resolved);
    if (feed) {
      try {
        const ftso = await readFtso(feed.feedId);
        if (ftso?.price) {
          noteSource("ftso", true, null);
          const info = await applyUsdDenominatedPrice(
            ftso.price,
            resolved,
            "ftso",
            currency
          );
          if (info.price != null) {
            remember(key, info.price, "ftso");
          }
          return info;
        }
        noteSource("ftso", false, "empty");
      } catch (err) {
        noteSource("ftso", false, err.message);
        log.warn("ftso price failed", { feed: feed.name, error: err.message });
      }
    }

    try {
      const cgPrice = await fetchCoinGeckoPrice(
        resolved.address,
        resolved.isNative,
        currency
      );
      if (cgPrice) {
        noteSource("coingecko", true, null);
        remember(key, cgPrice, "coingecko");
        return decorate(cgPrice, resolved, "coingecko", currency);
      }
      noteSource("coingecko", false, "empty");
    } catch (err) {
      noteSource("coingecko", false, err.message);
      log.warn("coingecko price failed", { error: err.message });
    }

    if (!resolved.isNative && resolved.address) {
      try {
        const dexUsdPrice = await fetchGeckoTerminalPrice(resolved.address);
        if (dexUsdPrice) {
          noteSource("dex", true, null);
          const info = await applyUsdDenominatedPrice(
            dexUsdPrice,
            resolved,
            "dex",
            currency
          );
          if (info.price != null) {
            remember(key, info.price, "dex");
          }
          return info;
        }
        noteSource("dex", false, "empty");
      } catch (err) {
        noteSource("dex", false, err.message);
        log.warn("geckoterminal price failed", { error: err.message });
      }
    }

    return decorate(null, resolved, null, currency);
  } catch (err) {
    log.warn("price fetch error", { error: err.message });
    const code = normalizeCurrency(currency) || DEFAULT_CURRENCY;
    return {
      price: null,
      currency: code,
      estimatedFromWflr: false,
      source: null,
      sourceLabel: null,
      sourceAttribution: null,
    };
  }
}

async function getTokenPrice(contractAddress, isNative = false, currency = DEFAULT_CURRENCY) {
  const info = await getTokenPriceInfo(contractAddress, isNative, currency);
  return info.price;
}

function getPriceSourceHealth() {
  return {
    ftso: { ...sourceHealth.ftso },
    coingecko: { ...sourceHealth.coingecko },
    dex: { ...sourceHealth.dex },
  };
}

function resetPriceCacheForTests() {
  for (const key of Object.keys(priceCache)) {
    delete priceCache[key];
  }
  for (const key of Object.keys(fxCache)) {
    delete fxCache[key];
  }
  ftsoReaderOverride = null;
  sleepFn = sleep;
  for (const source of Object.keys(sourceHealth)) {
    sourceHealth[source] = { ok: null, checkedAt: null, error: null };
  }
}

function setFtsoReaderForTests(reader) {
  ftsoReaderOverride = reader;
}

function setPriceSleepForTests(fn) {
  sleepFn = fn;
}

module.exports = getTokenPrice;
module.exports.resetPriceCacheForTests = resetPriceCacheForTests;
module.exports.fetchGeckoTerminalPrice = fetchGeckoTerminalPrice;
module.exports.fetchGeckoTerminalPrices = fetchGeckoTerminalPrices;
module.exports.getTokenPriceInfo = getTokenPriceInfo;
module.exports.resolvePriceRequest = resolvePriceRequest;
module.exports.isRflrContract = isRflrContract;
module.exports.feedForRequest = feedForRequest;
module.exports.getPriceSourceHealth = getPriceSourceHealth;
module.exports.setFtsoReaderForTests = setFtsoReaderForTests;
module.exports.setPriceSleepForTests = setPriceSleepForTests;
module.exports.sourceLabel = sourceLabel;
module.exports.priceSourceAttribution = priceSourceAttribution;
module.exports.usdToCurrencyFactor = usdToCurrencyFactor;
module.exports.convertUsdPrice = convertUsdPrice;
module.exports.WFLR_ADDRESS = WFLR_ADDRESS;
module.exports.RNAT_ADDRESS = RNAT_ADDRESS;
module.exports.FXRP_ADDRESS = FXRP_ADDRESS;
module.exports.FLARE_CONTRACT_REGISTRY = FLARE_CONTRACT_REGISTRY;
module.exports.FLR_USD_FEED = FLR_USD_FEED;
module.exports.XRP_USD_FEED = XRP_USD_FEED;
module.exports.RFLR_PRICE_NOTE = RFLR_PRICE_NOTE;
module.exports.GECKO_ACCEPT = GECKO_ACCEPT;
