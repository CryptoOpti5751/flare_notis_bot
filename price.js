const axios = require("axios");

const priceCache = {};
const CACHE_DURATION = 60 * 1000;
const GECKO_TERMINAL_NETWORK = "flare";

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
        const key = isNative ? "flare-native" : contractAddress.toLowerCase();

        if (
            priceCache[key] &&
            Date.now() - priceCache[key].timestamp < CACHE_DURATION
        ) {
            return priceCache[key].price;
        }

        let price = await fetchCoinGeckoPrice(contractAddress, isNative);

        if (!price && !isNative && contractAddress) {
            price = await fetchGeckoTerminalPrice(contractAddress);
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

function resetPriceCacheForTests() {
    for (const key of Object.keys(priceCache)) {
        delete priceCache[key];
    }
}

module.exports = getTokenPrice;
module.exports.resetPriceCacheForTests = resetPriceCacheForTests;
module.exports.fetchGeckoTerminalPrice = fetchGeckoTerminalPrice;
