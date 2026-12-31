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
    feedForRequest,
    setFtsoReaderForTests,
    setPriceSleepForTests,
    fetchGeckoTerminalPrices,
    RFLR_PRICE_NOTE,
    RNAT_ADDRESS,
    WFLR_ADDRESS,
    FXRP_ADDRESS,
    FLR_USD_FEED,
    XRP_USD_FEED,
    GECKO_ACCEPT,
    priceSourceAttribution,
} = require("../price");
const { formatFiatEstimate } = require("../currency");

/** Matches notify.js fiat suffix for token transfer lines */
function telegramUsdSuffix(amount, price) {
    return formatFiatEstimate(amount, price, "usd");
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
        setFtsoReaderForTests(async () => null);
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
        setFtsoReaderForTests(async () => null);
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
        setFtsoReaderForTests(async () => null);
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

function feedId(category, name) {
    const bytes = Buffer.alloc(21);
    bytes[0] = category;
    Buffer.from(name, "utf8").copy(bytes, 1);
    return "0x" + bytes.toString("hex");
}

async function testFeedIdsMatchFtsoEncoding() {
    assert.strictEqual(feedId(1, "FLR/USD"), FLR_USD_FEED);
    assert.strictEqual(feedId(1, "XRP/USD"), XRP_USD_FEED);
    assert.strictEqual(feedForRequest({ isNative: true }).feedId, FLR_USD_FEED);
    assert.strictEqual(
        feedForRequest({ isNative: false, address: FXRP_ADDRESS }).feedId,
        XRP_USD_FEED
    );
    assert.strictEqual(
        feedForRequest({ isNative: false, address: WFLR_ADDRESS }).feedId,
        FLR_USD_FEED
    );
    assert.strictEqual(
        feedForRequest({ isNative: false, address: "0x" + "11".repeat(20) }),
        null
    );
}

async function testFtsoUsedBeforeCoinGeckoForFlr() {
    const calls = [];
    await withMockedAxiosGet(async () => {
        throw new Error("HTTP price source should not be called when FTSO hits");
    }, async () => {
        setFtsoReaderForTests(async (id) => {
            calls.push(id);
            return { price: 0.0125 };
        });
        const info = await getTokenPriceInfo(null, true);
        assert.strictEqual(info.price, 0.0125);
        assert.strictEqual(info.source, "ftso");
        assert.strictEqual(info.sourceLabel, "FTSO");
        assert.strictEqual(info.estimatedFromWflr, false);
        assert.deepStrictEqual(calls, [FLR_USD_FEED]);
        assert.strictEqual(telegramUsdSuffix("2", info.price), " (~$0.03 USD)");
    });
}

async function testFtsoFailureFallsThroughToCoinGeckoThenDex() {
    const fxrp = FXRP_ADDRESS;
    const calls = [];
    await withMockedAxiosGet(async (url, config) => {
        calls.push({ url, headers: config?.headers });
        if (url.includes("coingecko.com")) {
            return { data: {} };
        }
        if (url.includes("/tokens/multi/")) {
            return {
                data: {
                    data: [
                        {
                            attributes: {
                                address: fxrp,
                                price_usd: "0.77",
                            },
                        },
                    ],
                },
            };
        }
        throw new Error(`Unexpected URL: ${url}`);
    }, async () => {
        setFtsoReaderForTests(async () => {
            throw new Error("ftso down");
        });
        const info = await getTokenPriceInfo(fxrp);
        assert.strictEqual(info.price, 0.77);
        assert.strictEqual(info.sourceLabel, "DEX");
        assert.ok(calls.some((call) => call.url.includes("coingecko.com")));
        assert.ok(calls.some((call) => call.url.includes("/tokens/multi/")));
        assert.ok(
            calls.findIndex((call) => call.url.includes("coingecko.com")) <
                calls.findIndex((call) => call.url.includes("geckoterminal.com"))
        );
        const gecko = calls.find((call) => call.url.includes("geckoterminal.com"));
        assert.strictEqual(gecko.headers.Accept, GECKO_ACCEPT);
    });
}

async function testCoinGecko429Backoff() {
    const slept = [];
    let hits = 0;
    setPriceSleepForTests(async (ms) => {
        slept.push(ms);
    });
    await withMockedAxiosGet(async (url) => {
        if (!url.includes("coingecko.com")) {
            throw new Error(`Unexpected URL: ${url}`);
        }
        hits += 1;
        if (hits === 1) {
            const err = new Error("429");
            err.response = {
                status: 429,
                headers: { "retry-after": "0" },
            };
            throw err;
        }
        return { data: { "flare-networks": { usd: 0.2 } } };
    }, async () => {
        setFtsoReaderForTests(async () => null);
        setPriceSleepForTests(async (ms) => {
            slept.push(ms);
        });
        const price = await getTokenPrice(null, true);
        assert.strictEqual(price, 0.2);
        assert.deepStrictEqual(slept, [0]);
    });
}

async function testRflrUsesFtsoFlrFeed() {
    await withMockedAxiosGet(async () => {
        throw new Error("rFLR FTSO hit should not call HTTP");
    }, async () => {
        setFtsoReaderForTests(async (id) => {
            assert.strictEqual(id, FLR_USD_FEED);
            return { price: 0.02 };
        });
        const info = await getTokenPriceInfo(RNAT_ADDRESS);
        assert.strictEqual(info.price, 0.02);
        assert.strictEqual(info.estimatedFromWflr, true);
        assert.strictEqual(info.sourceLabel, "FTSO");
    });
}

async function testEurConversionFromFtsoUsd() {
    await withMockedAxiosGet(async (url, config) => {
        if (url.includes("coingecko.com") && config?.params?.ids === "tether") {
            return {
                data: { tether: { usd: 1, eur: 0.9 } },
            };
        }
        throw new Error(`Unexpected URL: ${url} ${JSON.stringify(config?.params)}`);
    }, async () => {
        setFtsoReaderForTests(async () => ({ price: 0.1 }));
        const info = await getTokenPriceInfo(null, true, "eur");
        assert.strictEqual(info.currency, "eur");
        assert.ok(Math.abs(info.price - 0.09) < 1e-9);
        assert.strictEqual(priceSourceAttribution(info.source), "Price data by Flare FTSO");
        assert.ok(formatFiatEstimate("10", info.price, "eur").includes("EUR"));
    });
}

async function testGeckoTerminalBatch() {
    const a = "0x" + "11".repeat(20);
    const b = "0x" + "22".repeat(20);
    await withMockedAxiosGet(async (url) => {
        assert.ok(url.includes("/tokens/multi/"));
        assert.ok(url.includes(a));
        assert.ok(url.includes(b));
        return {
            data: {
                data: [
                    { attributes: { address: a, price_usd: "1.5" } },
                    { attributes: { address: b, price_usd: "2.5" } },
                ],
            },
        };
    }, async () => {
        const prices = await fetchGeckoTerminalPrices([a, b, a]);
        assert.strictEqual(prices.get(a), 1.5);
        assert.strictEqual(prices.get(b), 2.5);
    });
}

async function main() {
    await testGeckoTerminalFallbackWhenCoinGeckoMissing();
    await testCoinGeckoUsedWithoutGeckoTerminalWhenListed();
    await testLiveGeckoTerminalFlareToken();
    await testLiveDexOnlyPathViaFallback();
    await testRflrResolvesToWflrFeed();
    await testNonRflrNotMarkedAsEstimate();
    await testFeedIdsMatchFtsoEncoding();
    await testFtsoUsedBeforeCoinGeckoForFlr();
    await testFtsoFailureFallsThroughToCoinGeckoThenDex();
    await testCoinGecko429Backoff();
    await testRflrUsesFtsoFlrFeed();
    await testEurConversionFromFtsoUsd();
    await testGeckoTerminalBatch();
    console.log("price.test.js: all assertions passed");
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
