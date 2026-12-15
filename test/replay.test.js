const assert = require("assert");
const { ethers } = require("ethers");
const { openStore } = require("../db");
const { erc20Iface } = require("../txParse");
const { replayRange } = require("../flareWatcher");

const WATCH = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const STRANGER = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const TOKEN = "0xcccccccccccccccccccccccccccccccccccccccc";
const TX_HASH = "0x" + "cd".repeat(32);

function logAt(blockNumber) {
  const encoded = erc20Iface.encodeEventLog("Transfer", [STRANGER, WATCH, 2_000_000n]);
  return {
    address: TOKEN,
    topics: encoded.topics,
    data: encoded.data,
    transactionHash: TX_HASH,
    blockNumber,
    index: 0,
  };
}

function provider() {
  const log = logAt(15);
  return {
    async getLogs() {
      return [log];
    },
    async getBlock(number) {
      return {
        number,
        timestamp: 1_700_000_000,
        transactions: [
          {
            hash: TX_HASH,
            from: STRANGER,
            to: TOKEN,
            value: 0n,
            data: "0x",
          },
        ],
      };
    },
    async getTransactionReceipt() {
      return { status: 1, blockNumber: 15, logs: [log] };
    },
  };
}

async function testReplayReachesOnlyRequesterAndSkipsDedupe() {
  const store = await openStore(":memory:");
  await store.setLastProcessedBlock(100);
  await store.addWatch("1", WATCH, null);
  await store.addWatch("2", WATCH, null);
  const sent = [];
  let claims = 0;
  const originalClaim = store.claimNotification.bind(store);
  store.claimNotification = async (...args) => {
    claims += 1;
    return originalClaim(...args);
  };

  const result = await replayRange({
    from: 15,
    to: 15,
    requesterChatId: "2",
    silent: false,
    store,
    watches: [{ chatId: "1", address: WATCH, nickname: null }],
    rpcCall: async (fn) => fn(provider()),
    fetchInternal: async () => [],
    getTokenMeta: async () => ({ symbol: "FXRP", decimals: 6 }),
    getTokenPriceInfo: async () => ({
      price: null,
      source: null,
      sourceLabel: null,
      estimatedFromWflr: false,
    }),
    send: async (chatId, text) => {
      sent.push({ chatId: String(chatId), text });
    },
  });

  assert.strictEqual(result.matched, 1);
  assert.strictEqual(claims, 0);
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(sent[0].chatId, "2");
  assert.ok(sent[0].text.startsWith("🔁 Replay\n"));
  assert.ok(sent[0].text.includes("🪙 Received 2.0 FXRP"));
  assert.strictEqual(await store.getLastProcessedBlock(), 100);
  assert.strictEqual(await store.claimNotification("1", TX_HASH), true);
  await store.close();
}

async function testSilentReplaySendsNothing() {
  const store = await openStore(":memory:");
  const sent = [];
  const result = await replayRange({
    from: 15,
    to: 15,
    requesterChatId: "2",
    silent: true,
    store,
    watches: [{ chatId: "9", address: WATCH }],
    rpcCall: async (fn) => fn(provider()),
    fetchInternal: async () => [],
    getTokenMeta: async () => ({ symbol: "FXRP", decimals: 6 }),
    getTokenPriceInfo: async () => ({ price: null, estimatedFromWflr: false }),
    send: async (chatId, text) => {
      sent.push({ chatId, text });
    },
  });
  assert.strictEqual(result.matched, 1);
  assert.strictEqual(sent.length, 0);
  await store.close();
}

async function main() {
  assert.ok(ethers.isAddress(WATCH));
  await testReplayReachesOnlyRequesterAndSkipsDedupe();
  await testSilentReplaySendsNothing();
  console.log("replay.test.js: all assertions passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
