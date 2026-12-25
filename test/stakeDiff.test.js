const assert = require("assert");
const { ethers } = require("ethers");
const { diffStakeEvents, mergeStakeIntoBalanceSnap } = require("../stakeDiff");

function snap(overrides) {
  return {
    availableOnC: "0",
    availableOnP: "0",
    stakedOnP: "0",
    notImportedToC: "0",
    notImportedToP: "0",
    activeTxIds: [],
    stakesByTxId: {},
    ...overrides,
  };
}

function main() {
  const stakeWei = ethers.parseEther("100");
  const prev = snap({
    stakedOnP: String(stakeWei),
    activeTxIds: ["tx1"],
    stakesByTxId: { tx1: { txId: "tx1", nodeId: "node", amount: String(stakeWei) } },
  });
  const next = snap({
    stakedOnP: "0",
    availableOnP: String(stakeWei),
    activeTxIds: [],
  });
  const s4 = diffStakeEvents(prev, next, { nowMs: Date.now() });
  assert.ok(s4.events.some((event) => event.type === "S4"));

  const prev2 = snap({ activeTxIds: [] });
  const next2 = snap({
    activeTxIds: ["tx9"],
    stakesByTxId: {
      tx9: { txId: "tx9", nodeId: "NodeID-abc", amount: String(stakeWei) },
    },
    stakedOnP: String(stakeWei),
  });
  const s3 = diffStakeEvents(prev2, next2);
  assert.ok(s3.events.some((event) => event.type === "S3"));

  const merged = mergeStakeIntoBalanceSnap(
  {
      availableOnC: "1",
      availableOnP: "2",
      stakedOnP: "3",
      notImportedToC: "0",
      notImportedToP: "0",
    },
    [{ txId: "a", nodeId: "n", amount: 1n, startTime: 1n, endTime: 2n, type: "delegator" }]
  );
  assert.deepStrictEqual(merged.activeTxIds, ["a"]);

  console.log("stakeDiff.test.js: all assertions passed");
}

try {
  main();
} catch (err) {
  console.error(err);
  process.exit(1);
}