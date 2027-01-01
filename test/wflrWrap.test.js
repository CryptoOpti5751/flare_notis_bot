const assert = require("node:assert/strict");
const { describeTransaction } = require("../txDescribe");
const { describeWflrWrap, WFLR_DEPOSIT_SELECTOR, SUMMARY } = require("../wflrWrap");
const { WFLR_ADDRESS } = require("../price");

const WATCH = "0x776e3cc00a9471bf071a8c798fdc0671c6e5ed37";
const ZERO = "0x0000000000000000000000000000000000000000";

console.log("wflrWrap tests");

{
  const tokenTransfers = [
    {
      symbol: "FLR",
      amount: "10000.0",
      from: WATCH,
      to: WFLR_ADDRESS,
    },
    {
      symbol: "WFLR",
      amount: "10000.0",
      from: ZERO,
      to: WATCH,
      contract: WFLR_ADDRESS,
    },
  ];
  const tx = {
    from: WATCH,
    to: WFLR_ADDRESS,
    data: WFLR_DEPOSIT_SELECTOR,
    value: 10_000n * 10n ** 18n,
  };
  const result = describeWflrWrap({
    tx,
    selectors: [WFLR_DEPOSIT_SELECTOR],
    watchAddress: WATCH,
    tokenTransfers,
  });
  assert.strictEqual(result.summary, SUMMARY);
  assert.strictEqual(result.detail, "Wrapped 10000.0 FLR → 10000.0 wFLR");

  const activity = describeTransaction({
    tx,
    receipt: { logs: [] },
    watchAddress: WATCH,
    tokenTransfers,
  });
  assert.strictEqual(activity.category, "wflr_wrap");
  assert.strictEqual(activity.summary, SUMMARY);
  assert.strictEqual(activity.detail, result.detail);
  assert.notStrictEqual(activity.category, "swap");
}

console.log("All wflrWrap tests passed.");