const assert = require("node:assert/strict");
const { describeTransaction } = require("../txDescribe");
const {
  FLARECAT_FXRP_SENDER,
  SUMMARY,
  describeFlareCatFxrpReward,
} = require("../flareCatFxrpReward");
const { FXRP_ADDRESS } = require("../price");

const WATCH = "0x776e3cc00a9471bf071a8c798fdc0671c6e5ed37";

console.log("flareCatFxrpReward tests");

{
  const result = describeFlareCatFxrpReward({
    watchAddress: WATCH,
    tokenTransfers: [
      {
        symbol: "FXRP",
        contract: FXRP_ADDRESS,
        amount: "0.000011",
        from: FLARECAT_FXRP_SENDER,
        to: WATCH,
      },
    ],
  });
  assert.ok(result);
  assert.strictEqual(result.summary, SUMMARY);
  assert.strictEqual(result.category, "flarecat_fxrp_reward");
}

{
  const result = describeFlareCatFxrpReward({
    watchAddress: WATCH,
    tokenTransfers: [
      {
        symbol: "FXRP",
        contract: FXRP_ADDRESS,
        amount: "1",
        from: "0x0000000000000000000000000000000000000001",
        to: WATCH,
      },
    ],
  });
  assert.strictEqual(result, null);
}

{
  const activity = describeTransaction({
    tx: {
      hash: "0x5ad4ca75d6ffdd10042c5f112f7cc3c61454493106b15cf12aa4ee203e03e1fd",
      from: FLARECAT_FXRP_SENDER,
      to: WATCH,
      data: "0x",
      value: 0n,
    },
    receipt: { logs: [] },
    watchAddress: WATCH,
    tokenTransfers: [
      {
        symbol: "FXRP",
        contract: FXRP_ADDRESS,
        amount: "0.000011",
        from: FLARECAT_FXRP_SENDER,
        to: WATCH,
      },
    ],
  });
  assert.strictEqual(activity.summary, SUMMARY);
  assert.strictEqual(activity.category, "flarecat_fxrp_reward");
}

console.log("All flareCatFxrpReward tests passed.");