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
    getTokenPriceInfo,
    resolvePriceRequest,
    RFLR_PRICE_NOTE,
    RNAT_ADDRESS,
    WFLR_ADDRESS,
} = require("../price");

/** Matches flareWatcher.js USD suffix for token transfer lines */
function telegramUsdSuffix(amount, price) {
    if (!price) {
        return "";
    }
    const value = (parseFloat(amount) * price).toFixed(2);
    return ` (~$${value} USD)`;
}

/** Matches flareWatcher.js footer when rFLR used a wFLR estimate */
function telegramRflrEstimateNote(estimatedFromWflr) {
    return estimatedFromWflr ? `ℹ️ ${RFLR_PRICE_NOTE}\n` : "";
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

async function testRflrResolvesToWflrFeed() {
    const resolved = resolvePriceRequest(RNAT_ADDRESS);
    assert.strictEqual(resolved.address, WFLR_ADDRESS);
    assert.strictEqual(resolved.estimatedFromWflr, true);

    const calls = [];
    await withMockedAxiosGet(async (url, config) => {
        calls.push({ url, params: config?.params });
        if (url.includes("coingecko.com")) {
            const addr = config?.params?.contract_addresses?.toLowerCase();
            assert.strictEqual(addr, WFLR_ADDRESS);
            return {
                data: {
                    [WFLR_ADDRESS]: { usd: 0.0175 },
                },
            };
        }
        throw new Error(`Unexpected URL: ${url}`);
    }, async () => {
        const info = await getTokenPriceInfo(RNAT_ADDRESS);
        assert.strictEqual(info.price, 0.0175);
        assert.strictEqual(info.estimatedFromWflr, true);

        const suffix = telegramUsdSuffix("39.855129", info.price);
        assert.strictEqual(suffix, " (~$0.70 USD)");
        assert.strictEqual(
            telegramRflrEstimateNote(info.estimatedFromWflr),
            `ℹ️ ${RFLR_PRICE_NOTE}\n`
        );
        assert.ok(
            calls.every(
                (c) =>
                    !c.params?.contract_addresses ||
                    c.params.contract_addresses.toLowerCase() === WFLR_ADDRESS
            ),
            "rFLR price requests must hit the wFLR feed, not RNat"
        );
    });
}

async function testNonRflrNotMarkedAsEstimate() {
    const token = "0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef";
    await withMockedAxiosGet(async (url) => {
        if (url.includes("coingecko.com")) {
            return {
                data: {
                    [token]: { usd: 1.25 },
                },
            };
        }
        throw new Error(`Unexpected URL: ${url}`);
    }, async () => {
        const info = await getTokenPriceInfo(token);
        assert.strictEqual(info.price, 1.25);
        assert.strictEqual(info.estimatedFromWflr, false);
        assert.strictEqual(telegramRflrEstimateNote(false), "");
    });
}

async function main() {
    await testGeckoTerminalFallbackWhenCoinGeckoMissing();
    await testCoinGeckoUsedWithoutGeckoTerminalWhenListed();
    await testLiveGeckoTerminalFlareToken();
    await testLiveDexOnlyPathViaFallback();
    await testRflrResolvesToWflrFeed();
    await testNonRflrNotMarkedAsEstimate();
    console.log("price.test.js: all assertions passed");
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
