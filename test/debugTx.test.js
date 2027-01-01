const assert = require("assert");
const {
  formatDebugMessage,
  resolveWatchAddress,
  isTxHash,
} = require("../debugTx");
const { lookupFlareContract } = require("../txDescribe");

console.log("debugTx tests");

{
  const tx = {
    from: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    to: "0x8a1e35f5c98c4e85b36b7b253222eee17773b2781",
    hash: "0x" + "a".repeat(64),
  };
  const watch = resolveWatchAddress(tx, null, [
    { address: "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" },
    { address: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" },
  ]);
  assert.strictEqual(watch, tx.from);
}

{
  const { FLARECAT_FXRP_SENDER } = require("../flareCatFxrpReward");
  const relayer = "0x896ad5612c25cd620120d57c27b93f3e69364204";
  const recipient = "0x776e3cc00a9471bf071a8c798fdc0671c6e5ed37";
  const transferTopic =
    "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
  const topicAddr = (a) =>
    "0x000000000000000000000000" + a.slice(2).toLowerCase();
  const receipt = {
    logs: [
      {
        topics: [
          transferTopic,
          topicAddr(FLARECAT_FXRP_SENDER),
          topicAddr(recipient),
        ],
      },
    ],
  };
  const tx = { from: relayer, to: FLARECAT_FXRP_SENDER };
  const watch = resolveWatchAddress(tx, null, [{ address: recipient }], receipt);
  assert.strictEqual(watch, recipient);
}

{
  const tx = {
    from: "0xcccccccccccccccccccccccccccccccccccccccc",
    to: "0xdddddddddddddddddddddddddddddddddddddddd",
  };
  const watch = resolveWatchAddress(tx, "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee", []);
  assert.strictEqual(watch, "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee");
}

{
  const flare = lookupFlareContract("0x8a1E35F5c98C4E85B36B7B253222eE17773b2781");
  assert.strictEqual(flare.protocol, "SparkDEX");

  const msg = formatDebugMessage({
    tx: {
      hash: "0x" + "f".repeat(64),
      from: "0xaaa",
      to: "0x8a1e35f5c98c4e85b36b7b253222ee17773b2781",
    },
    receipt: { blockNumber: 123, status: 1 },
    watchAddress: "0xaaa",
    tokenTransfers: [],
    activity: {
      category: "swap",
      summary: "Token swap (SparkDEX)",
      protocol: "SparkDEX",
      detail: "Swapped 1 USDT0 → 2 FXRP",
    },
    flareTarget: flare,
  });

  assert.ok(msg.includes("SparkDEX V3 SwapRouter"));
  assert.ok(msg.includes("Primary protocol"));
  assert.ok(msg.includes("Category: swap"));
  assert.ok(!msg.includes("📋 Activity:"), "technical appendix omits duplicate activity block");
}

assert.ok(isTxHash("0x" + "a".repeat(64)));
assert.ok(!isTxHash("0xabc"));

{
  const db = require("../db");
  assert.strictEqual(db.listWatches, undefined);
}

async function testDebugTransactionUsesStoreListWatches() {
  const { debugTransaction } = require("../debugTx");
  const { openStore } = require("../db");
  const store = await openStore(":memory:");
  await store.addWatch("99", "0x" + "aa".repeat(20), "mine");
  const hash = "0x" + "b".repeat(64);
  const provider = {
    async getTransaction() {
      return {
        hash,
        from: "0x" + "aa".repeat(20),
        to: "0x" + "bb".repeat(20),
        data: "0x",
        value: 0n,
      };
    },
    async getTransactionReceipt() {
      return { blockNumber: 1, status: 1, logs: [] };
    },
    async getBlock() {
      return { timestamp: 1_700_000_000 };
    },
  };
  const msg = await debugTransaction(hash, { chatId: "99", store, provider });
  assert.ok(msg.includes(hash));
  await store.close();
}

testDebugTransactionUsesStoreListWatches()
  .then(() => {
    console.log("All debugTx tests passed.");
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
