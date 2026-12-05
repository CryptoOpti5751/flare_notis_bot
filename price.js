const axios = require("axios");

const priceCache = {};
const CACHE_DURATION = 60 * 1000;
const GECKO_TERMINAL_NETWORK = "flare";

/** Wrapped FLR — used as the USD proxy for vested rFLR. */
const WFLR_ADDRESS = "0x1d80c49bbbcd1c0911346656b529df9e5c2f783d";
/** RNat / rFLR — no direct market feed; priced via wFLR. */
const RNAT_ADDRESS = "0x26d460c3cf931fb2014fa436a49e3af08619810e";

const RFLR_PRICE_NOTE = "rFLR price estimated using wFLR price";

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

async function fetchCoinGeckoPrice(contractAddress, isNative) {
    if (isNative) {
        const response = await axios.get(
            "https://api.coingecko.com/api/v3/simple/price",
            {
                params: {
                    ids: "flare-networks",
                    vs_currencies: "usd",
                },
            }
        );
        return response.data["flare-networks"]?.usd ?? null;
    }

    const response = await axios.get(
        "https://api.coingecko.com/api/v3/simple/token_price/flare-network",
        {
            params: {
                contract_addresses: contractAddress,
                vs_currencies: "usd",
            },
        }
    );

    return response.data[contractAddress.toLowerCase()]?.usd ?? null;
}

async function fetchGeckoTerminalPrice(contractAddress) {
    const address = contractAddress.toLowerCase();
    const url = `https://api.geckoterminal.com/api/v2/networks/${GECKO_TERMINAL_NETWORK}/tokens/${address}`;

    const response = await axios.get(url);
    const raw = response.data?.data?.attributes?.price_usd;
    if (raw == null || raw === "") {
        return null;
    }

    const price = parseFloat(raw);
    return Number.isFinite(price) ? price : null;
}

async function getTokenPrice(contractAddress, isNative = false) {
    try {
        const resolved = resolvePriceRequest(contractAddress, isNative);
        const key = resolved.isNative
            ? "flare-native"
            : resolved.address?.toLowerCase();

        if (!key) {
            return null;
        }

        if (
            priceCache[key] &&
            Date.now() - priceCache[key].timestamp < CACHE_DURATION
        ) {
            return priceCache[key].price;
        }

        let price = await fetchCoinGeckoPrice(
            resolved.address,
            resolved.isNative
        );

        if (!price && !resolved.isNative && resolved.address) {
            price = await fetchGeckoTerminalPrice(resolved.address);
        }

        if (!price) {
            return null;
        }

        priceCache[key] = {
            price,
            timestamp: Date.now(),
        };

        return price;
    } catch (err) {
        console.log("Price fetch error:", err.message);
        return null;
    }
}

/**
 * Same as getTokenPrice, plus whether the value is a wFLR stand-in for rFLR.
 * @returns {Promise<{ price: number|null, estimatedFromWflr: boolean }>}
 */
async function getTokenPriceInfo(contractAddress, isNative = false) {
    const resolved = resolvePriceRequest(contractAddress, isNative);
    const price = await getTokenPrice(contractAddress, isNative);
    return {
        price,
        estimatedFromWflr: Boolean(price && resolved.estimatedFromWflr),
    };
}

function resetPriceCacheForTests() {
    for (const key of Object.keys(priceCache)) {
        delete priceCache[key];
    }
}

module.exports = getTokenPrice;
module.exports.resetPriceCacheForTests = resetPriceCacheForTests;
module.exports.fetchGeckoTerminalPrice = fetchGeckoTerminalPrice;
module.exports.getTokenPriceInfo = getTokenPriceInfo;
module.exports.resolvePriceRequest = resolvePriceRequest;
module.exports.isRflrContract = isRflrContract;
module.exports.WFLR_ADDRESS = WFLR_ADDRESS;
module.exports.RNAT_ADDRESS = RNAT_ADDRESS;
module.exports.RFLR_PRICE_NOTE = RFLR_PRICE_NOTE;
