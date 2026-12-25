const assert = require("assert");
const { openStore } = require("../db");

async function main() {
  const store = await openStore(":memory:");
  const addr = "0x" + "aa".repeat(20);
  await store.addWatch("7", addr, "x");
  const row = (await store.listWatches("7"))[0];
  assert.strictEqual(Number(row.cross_chain_alerts), 1);
  assert.strictEqual(row.p_address, null);

  await store.setWatchPAddress("7", addr, "flare1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqh9r3g9");
  await store.setCrossChainAlerts("7", addr, false);
  const updated = (await store.listWatches("7"))[0];
  assert.strictEqual(Number(updated.cross_chain_alerts), 0);
  assert.ok(updated.p_address);

  const cross = await store.getCrossChainWatches();
  assert.strictEqual(cross.length, 0);

  await store.setCrossChainAlerts("7", addr, true);
  assert.strictEqual((await store.getCrossChainWatches()).length, 1);

  await store.setState(`cross:7:${addr}:snap`, '{"a":1}');
  await store.clearCrossChainStateForWatch("7", addr);
  assert.strictEqual(await store.getState(`cross:7:${addr}:snap`), null);

  await store.close();
  console.log("crossChainDb.test.js: all assertions passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});