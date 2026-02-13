const axios = require("axios");

const priceCache = {};
const CACHE_DURATION = 60 * 1000;

async function getTokenPrice(contractAddress, isNative = false) {
    try {

        const key = isNative ? "flare-native" : contractAddress.toLowerCase();

        // Cache check
        if (
            priceCache[key] &&
            Date.now() - priceCache[key].timestamp < CACHE_DURATION
        ) {
            return priceCache[key].price;
        }

        let price = null;

        if (isNative) {

            const response = await axios.get(
                "https://api.coingecko.com/api/v3/simple/price",
                {
                    params: {
                        ids: "flare-networks",
                        vs_currencies: "usd"
                    }
                }
            );

            price = response.data["flare-networks"]?.usd;

        } else {

            const response = await axios.get(
                "https://api.coingecko.com/api/v3/simple/token_price/flare-network",
                {
                    params: {
                        contract_addresses: contractAddress,
                        vs_currencies: "usd"
                    }
                }
            );

            price = response.data[contractAddress.toLowerCase()]?.usd;
        }

        if (!price) return null;

        priceCache[key] = {
            price,
            timestamp: Date.now()
        };

        return price;

    } catch (err) {
        console.log("Price fetch error:", err.message);
        return null;
    }
}

module.exports = getTokenPrice;
