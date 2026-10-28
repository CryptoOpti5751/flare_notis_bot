/**
 * Verifies CoinGecko → GeckoTerminal price fallback and USD alert formatting.
 * Run: node test/price.test.js
 */

const assert = require("assert");
const axios = require("axios");
const getTokenPrice = require("../price");
const {
    resetPriceCacheForTests,
    fetchGeckoTerminalPrice,
} = require("../price");

/** Matches flareWatcher.js USD suffix for token transfer lines */
function telegramUsdSuffix(amount, price) {
    if (!price) {
        return "";
    }
    const value = (parseFloat(amount) * price).toFixed(2);
    return ` (~$${value} USD)`;
}

async function withMockedAxiosGet(mockFn, run) {
    const originalGet = axios.get;
    axios.get = mockFn;
    try {
        await run();
    } finally {
        axios.get = originalGet;
        resetPriceCacheForTests();
    }
}

async function testGeckoTerminalFallbackWhenCoinGeckoMissing() {
    const fxrp = "0xad552a648c74d49e10027ab8a618a3ad4901c5be";
    const calls = [];

    await withMockedAxiosGet(async (url, config) => {
        calls.push(url);
        if (url.includes("coingecko.com")) {
            return { data: {} };
        }
        if (url.includes("geckoterminal.com")) {
            return {
                data: {
                    data: {
                        attributes: { price_usd: "1.3282362739" },
                    },
                },
            };
        }
        throw new Error(`Unexpected URL: ${url}`);
    }, async () => {
        const price = await getTokenPrice(fxrp);
        assert.strictEqual(price, 1.3282362739);
        assert.ok(
            calls.some((u) => u.includes("coingecko.com")),
            "CoinGecko should be tried first"
        );
        assert.ok(
            calls.some((u) => u.includes("geckoterminal.com")),
            "GeckoTerminal should be used when CoinGecko has no price"
        );

        const suffix = telegramUsdSuffix("10", price);
        assert.strictEqual(suffix, " (~$13.28 USD)");
    });
}

async function testCoinGeckoUsedWithoutGeckoTerminalWhenListed() {
    const token = "0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef";
    const calls = [];

    await withMockedAxiosGet(async (url) => {
        calls.push(url);
        if (url.includes("coingecko.com")) {
            return {
                data: {
                    [token.toLowerCase()]: { usd: 0.42 },
                },
            };
        }
        throw new Error(`Unexpected URL: ${url}`);
    }, async () => {
        const price = await getTokenPrice(token);
        assert.strictEqual(price, 0.42);
        assert.strictEqual(calls.length, 1);
        assert.ok(calls[0].includes("coingecko.com"));
    });
}

async function testLiveGeckoTerminalFlareToken() {
    resetPriceCacheForTests();
    const fxrp = "0xad552a648c74d49e10027ab8a618a3ad4901c5be";
    const price = await fetchGeckoTerminalPrice(fxrp);
    assert.ok(price != null && price > 0, "FXRP should have a live DEX price");
}

async function testLiveDexOnlyPathViaFallback() {
    const fxrp = "0xad552a648c74d49e10027ab8a618a3ad4901c5be";
    const originalGet = axios.get;
    axios.get = async (url, config) => {
        if (url.includes("coingecko.com")) {
            return { data: {} };
        }
        return originalGet(url, config);
    };

    try {
        resetPriceCacheForTests();
        const price = await getTokenPrice(fxrp);
        assert.ok(price != null && price > 0);
        const alertLine = `🪙 Received 1 FXRP${telegramUsdSuffix("1", price)}`;
        assert.match(alertLine, /~\$\d+\.\d+ USD\)/);
    } finally {
        axios.get = originalGet;
        resetPriceCacheForTests();
    }
}

async function main() {
    await testGeckoTerminalFallbackWhenCoinGeckoMissing();
    await testCoinGeckoUsedWithoutGeckoTerminalWhenListed();
    await testLiveGeckoTerminalFlareToken();
    await testLiveDexOnlyPathViaFallback();
    console.log("price.test.js: all assertions passed");
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
