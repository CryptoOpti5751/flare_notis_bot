const assert = require("assert");
const { hydrateBlockTransactions, alertsForBlock } = require("../scan");

const WATCH = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const TX = "0x" + "cd".repeat(32);

async function testNativeFlrSendAfterHydrate() {
  const block = {
    number: 99,
    timestamp: 1_700_000_000,
    transactions: [TX],
  };
  const calls = [];
  const rpcCall = async (fn) => {
    const provider = {
      async getTransaction(hash) {
        calls.push(hash);
        if (hash !== TX) return null;
        return {
          hash: TX,
          from: WATCH,
          to: OTHER,
          value: 1_000_000_000_000_000_000n,
          data: "0x",
        };
      },
    };
    return fn(provider);
  };

  const before = alertsForBlock({
    blockNumber: 99,
    block,
    logs: [],
    internalItems: [],
    watches: [{ chatId: "1", address: WATCH }],
  });
  assert.strictEqual(before.length, 0, "hash-only blocks must not alert without hydrate");

  const hydrated = await hydrateBlockTransactions(block, rpcCall);
  assert.strictEqual(calls.length, 1);
  const alerts = alertsForBlock({
    blockNumber: 99,
    block: hydrated,
    logs: [],
    internalItems: [],
    watches: [{ chatId: "1", address: WATCH }],
  });
  assert.strictEqual(alerts.length, 1);
  assert.strictEqual(alerts[0].transfers[0].kind, "native");
  assert.strictEqual(alerts[0].transfers[0].amount, "1.0");
}

async function main() {
  await testNativeFlrSendAfterHydrate();
  console.log("hydrateBlock.test.js: all assertions passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});