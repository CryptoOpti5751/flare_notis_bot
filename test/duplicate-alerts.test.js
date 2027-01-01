/**
 * Poll overlap guard and notification claim/mark dedupe.
 * Run: node test/duplicate-alerts.test.js
 */

const assert = require("assert");
const { openStore } = require("../db");
const { runPoll, resetWatcherForTests } = require("../flareWatcher");

async function testPollOverlapGuard() {
  resetWatcherForTests();
  const store = await openStore(":memory:");
  await store.setLastProcessedBlock(100);
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  let entered = 0;
  const provider = {
    async getBlockNumber() {
      return 100;
    },
  };
  const rpcCall = async (fn) => {
    entered += 1;
    if (entered === 1) {
      await gate;
    }
    return fn(provider);
  };

  const first = runPoll({
    store,
    rpcCall,
    fetchInternal: async () => [],
    bot: null,
  });
  const second = await runPoll({
    store,
    rpcCall,
    fetchInternal: async () => [],
    bot: null,
  });
  assert.strictEqual(second.skipped, true);
  release();
  const finished = await first;
  assert.strictEqual(finished.ok, true);
  assert.strictEqual(finished.empty, true);
  await store.close();
  resetWatcherForTests();
}

async function testClaimThenMarkDedupes() {
  const store = await openStore(":memory:");
  const txHash = "0xabc123";
  const watchA = "0x" + "aa".repeat(20);
  const watchB = "0x" + "bb".repeat(20);

  assert.strictEqual(await store.claimNotification("chat-1", txHash, watchA), true);
  assert.strictEqual(await store.claimNotification("chat-1", txHash, watchA), true);
  assert.strictEqual(await store.claimNotification("chat-1", txHash, watchB), true);
  assert.strictEqual(await store.markNotificationSent("chat-1", txHash, watchA), true);
  assert.strictEqual(await store.claimNotification("chat-1", txHash, watchA), false);
  assert.strictEqual(await store.claimNotification("chat-1", txHash, watchB), true);
  assert.strictEqual(await store.markNotificationSent("chat-1", txHash, watchB), true);
  assert.strictEqual(await store.claimNotification("chat-1", txHash, watchB), false);
  assert.strictEqual(await store.claimNotification("chat-2", txHash, watchA), true);

  const stats = await store.getReportStats();
  assert.strictEqual(stats.alerts, 2);
  assert.ok(stats.lastAlertAt);
  await store.close();
}

async function main() {
  await testPollOverlapGuard();
  await testClaimThenMarkDedupes();
  console.log("duplicate-alerts.test.js: all assertions passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
