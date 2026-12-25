const assert = require("node:assert/strict");
const {
  describeDigitalDynamixNftReward,
  DD_NFT_REWARDS_CONTRACT,
  SUMMARY,
} = require("../digitalDynamixRewards");
const { describeTransaction } = require("../txDescribe");

const WATCH = "0x88759f9b9586b2863b9eb7d9f693fa363f832fd5";
const WFLR = "0x1d80c49bbbcd1c0911346656b529df9e5c2f783d";

console.log("digitalDynamixRewards tests");

const tx = {
  hash: "0x61445a40042b215a0d8b6bdddb5b9ffad3e63481da54c8c88c60e86c1455ff74",
  from: WATCH,
  to: DD_NFT_REWARDS_CONTRACT,
  data: "0xddd5e1b2",
  value: 0n,
};

const tokenTransfers = [
  {
    symbol: "WFLR",
    amount: "99.999999999999999992",
    from: DD_NFT_REWARDS_CONTRACT,
    to: WATCH,
    contract: WFLR,
  },
  {
    symbol: "OTHER",
    amount: "1.0",
    from: DD_NFT_REWARDS_CONTRACT,
    to: WATCH,
    contract: "0x79bc03d5cfa057fa805f3eed30b8b3b2ae8a3f81",
  },
];

{
  const result = describeDigitalDynamixNftReward({
    tx,
    watchAddress: WATCH,
    tokenTransfers,
  });
  assert.strictEqual(result.summary, SUMMARY);
  assert.match(result.detail, /WFLR/);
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

console.log("All digitalDynamixRewards tests passed.");