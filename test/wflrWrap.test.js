const assert = require("node:assert/strict");
const { describeTransaction } = require("../txDescribe");
const {
  describeWflrWrap,
  describeWflrUnwrap,
  WFLR_DEPOSIT_SELECTOR,
  WFLR_WITHDRAW_SELECTOR,
  WRAP_SUMMARY,
  UNWRAP_SUMMARY,
} = require("../wflrWrap");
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
  assert.strictEqual(result.summary, WRAP_SUMMARY);
  assert.strictEqual(result.detail, "Wrapped 10000.0 FLR → 10000.0 wFLR");

  const activity = describeTransaction({
    tx,
    receipt: { logs: [] },
    watchAddress: WATCH,
    tokenTransfers,
  });
  assert.strictEqual(activity.category, "wflr_wrap");
  assert.strictEqual(activity.summary, WRAP_SUMMARY);
  assert.strictEqual(activity.detail, result.detail);
  assert.notStrictEqual(activity.category, "swap");
}

{
  const MAIN = "0x77e45b1034b32f05f60f0df9d7182633f1f621ee";
  const tokenTransfers = [
    {
      symbol: "WFLR",
      amount: "50.0",
      from: MAIN,
      to: ZERO,
      contract: WFLR_ADDRESS,
    },
    {
      symbol: "FLR",
      amount: "50.0",
      from: WFLR_ADDRESS,
      to: MAIN,
    },
  ];
  const tx = {
    from: MAIN,
    to: WFLR_ADDRESS,
    data: WFLR_WITHDRAW_SELECTOR + "0".repeat(64),
    value: 0n,
  };
  const unwrap = describeWflrUnwrap({
    tx,
    selectors: [WFLR_WITHDRAW_SELECTOR],
    watchAddress: MAIN,
    tokenTransfers,
  });
  assert.strictEqual(unwrap.summary, UNWRAP_SUMMARY);
  assert.strictEqual(unwrap.detail, "Unwrapped 50.0 wFLR → 50.0 FLR");

  const activity = describeTransaction({
    tx,
    receipt: { logs: [] },
    watchAddress: MAIN,
    tokenTransfers,
  });
  assert.strictEqual(activity.category, "wflr_unwrap");
}

console.log("All wflrWrap tests passed.");