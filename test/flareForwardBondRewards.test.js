const assert = require("node:assert/strict");
const { ethers } = require("ethers");
const {
  describeFlareForwardBondReward,
  BOND_REWARD_CONTRACTS,
  SUMMARY,
} = require("../flareForwardBondRewards");
const { describeTransaction, collectCallSelectors } = require("../txDescribe");

const WATCH = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const BOND_FT_SO1 = "0x43efe3ec5084762f8ba0ddc6478a8c6b27810811";
const WFLR = "0x1d80c49bbbcd1c0911346656b529df9e5c2f783d";

console.log("flareForwardBondRewards tests");

const tx = {
  hash: "0xabc0000000000000000000000000000000000000000000000000000000000002",
  from: WATCH,
  to: BOND_FT_SO1,
  data: "0x5111530b",
  value: 0n,
};

const tokenTransfers = [
  {
    symbol: "WFLR",
    amount: "199.999999999999999997",
    from: BOND_FT_SO1,
    to: WATCH,
    contract: WFLR,
  },
];

{
  const result = describeFlareForwardBondReward({
    tx,
    selectors: collectCallSelectors(tx),
    watchAddress: WATCH,
    tokenTransfers,
  });
  assert.ok(result);
  assert.strictEqual(result.summary, SUMMARY);
  assert.strictEqual(result.category, "flareforward_bond_reward_claim");
  assert.match(result.detail, /Received.*WFLR/);
}

{
  const classified = describeTransaction({
    tx,
    receipt: { logs: [] },
    watchAddress: WATCH,
    tokenTransfers,
  });
  assert.strictEqual(classified.summary, SUMMARY);
  assert.notStrictEqual(classified.category, "token_transfer");
}

{
  assert.strictEqual(BOND_REWARD_CONTRACTS.size, 2);
}

console.log("All flareForwardBondRewards tests passed.");