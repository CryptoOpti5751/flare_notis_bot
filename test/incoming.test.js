const assert = require("assert");
const { openStore } = require("../db");
const { erc20Iface, getTokenMeta, clearTokenMetaCache } = require("../txParse");
const { RNAT_ADDRESS } = require("../price");
const {
  TRANSFER_TOPIC,
  fetchTransferLogs,
  alertsForBlock,
  legacyFromToMatch,
  padAddress,
} = require("../scan");
const { processRange } = require("../flareWatcher");

const WATCH = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const STRANGER = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const TOKEN = "0xcccccccccccccccccccccccccccccccccccccccc";
const TX_HASH = "0x" + "ab".repeat(32);

function incomingLog() {
  const encoded = erc20Iface.encodeEventLog("Transfer", [STRANGER, WATCH, 1_500_000n]);
  return {
    address: TOKEN,
    topics: encoded.topics,
    data: encoded.data,
    transactionHash: TX_HASH,
    blockNumber: 42,
    index: 1,
  };
}

async function testLogFilterUsesBothTopics() {
  const calls = [];
  const provider = {
    async getLogs(filter) {
      calls.push(filter);
      return [];
    },
  };
  await fetchTransferLogs(provider, [WATCH], 10, 12);
  assert.strictEqual(calls.length, 2);
  assert.strictEqual(calls[0].topics[0], TRANSFER_TOPIC);
  assert.strictEqual(calls[0].topics[1][0], padAddress(WATCH));
  assert.strictEqual(calls[1].topics[1], null);
  assert.strictEqual(calls[1].topics[2][0], padAddress(WATCH));
  assert.strictEqual(calls[0].fromBlock, 10);
  assert.strictEqual(calls[0].toBlock, 12);
}

async function testIncomingTransferIgnoredByFromToMatch() {
  const log = incomingLog();
  const tx = {
    hash: TX_HASH,
    from: STRANGER,
    to: TOKEN,
    value: 0n,
    data: "0xa9059cbb",
  };
  assert.strictEqual(legacyFromToMatch(tx, WATCH), false);

  const alerts = alertsForBlock({
    blockNumber: 42,
    block: { timestamp: 1_700_000_000, transactions: [tx] },
    logs: [log],
    internalItems: [],
    watches: [{ chatId: "9", address: WATCH, nickname: null }],
  });
  assert.strictEqual(alerts.length, 1);
  assert.strictEqual(alerts[0].transfers[0].kind, "erc20");
  assert.strictEqual(alerts[0].transfers[0].to, WATCH);
  assert.strictEqual(alerts[0].transfers[0].from, STRANGER);
  assert.strictEqual(alerts[0].tx.to, TOKEN);
}

async function testProcessRangeSendsIncomingAlert() {
  const store = await openStore(":memory:");
  await store.addWatch("9", WATCH, "Main");
  const log = incomingLog();
  const tx = {
    hash: TX_HASH,
    from: STRANGER,
    to: TOKEN,
    value: 0n,
    data: "0xa9059cbb",
  };
  const provider = {
    async getLogs() {
      return [log];
    },
    async getBlock() {
      return { number: 42, timestamp: 1_700_000_000, transactions: [tx] };
    },
    async getTransactionReceipt() {
      return { status: 1, blockNumber: 42, logs: [log] };
    },
  };
  const sent = [];
  await processRange({
    from: 42,
    to: 42,
    store,
    rpcCall: async (fn) => fn(provider),
    fetchInternal: async () => [],
    getTokenMeta: async () => ({ symbol: "USDT", decimals: 6 }),
    getTokenPriceInfo: async () => ({
      price: 1,
      currency: "usd",
      source: "dex",
      sourceAttribution: "Powered by CoinGecko API",
      estimatedFromWflr: false,
    }),
    send: async (chatId, text) => {
      sent.push({ chatId, text });
    },
  });
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(String(sent[0].chatId), "9");
  assert.ok(sent[0].text.includes("🪙 Received 1.5 USDT (~$1.50 USD)"));
  assert.ok(sent[0].text.includes("ℹ️ Powered by CoinGecko API"));
  assert.ok(sent[0].text.includes("📅 Date: 11/14/2023 UTC"));
  assert.ok(sent[0].text.includes("Main"));
  assert.strictEqual(await store.getLastProcessedBlock(), 42);
  assert.strictEqual(await store.claimNotification("9", TX_HASH, WATCH), false);
  await store.close();
}

async function testRnatSymbolWhenMetadataCallFails() {
  clearTokenMetaCache();
  const provider = {
    async call() {
      const err = new Error("execution reverted");
      err.code = "CALL_EXCEPTION";
      throw err;
    },
  };
  const meta = await getTokenMeta(RNAT_ADDRESS, provider);
  assert.strictEqual(meta.symbol, "rFLR");
  assert.strictEqual(meta.decimals, 18);
  clearTokenMetaCache();
}

async function testMetadataFallbackDoesNotDropTransfer() {
  clearTokenMetaCache();
  const provider = {
    async call() {
      const err = new Error("execution reverted");
      err.code = "CALL_EXCEPTION";
      throw err;
    },
  };
  const meta = await getTokenMeta(TOKEN, provider);
  assert.strictEqual(meta.symbol, "UNKNOWN");
  assert.strictEqual(meta.decimals, 18);

  clearTokenMetaCache();
  let attempts = 0;
  const flaky = {
    async call() {
      attempts += 1;
      const err = new Error("timeout");
      err.code = "TIMEOUT";
      throw err;
    },
  };
  await assert.rejects(() => getTokenMeta(TOKEN, flaky));
  await assert.rejects(() => getTokenMeta(TOKEN, flaky));
  const fallback = await getTokenMeta(TOKEN, flaky);
  assert.strictEqual(fallback.symbol, "UNKNOWN");
  assert.strictEqual(attempts, 6);
  clearTokenMetaCache();
}

async function main() {
  await testLogFilterUsesBothTopics();
  await testIncomingTransferIgnoredByFromToMatch();
  await testProcessRangeSendsIncomingAlert();
  await testRnatSymbolWhenMetadataCallFails();
  await testMetadataFallbackDoesNotDropTransfer();
  console.log("incoming.test.js: all assertions passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
