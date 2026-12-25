const assert = require("node:assert/strict");
const {
  describeDigitalDynamixNftReward,
  parseRewardClaimsFromReceipt,
  DD_NFT_REWARDS_CONTRACT,
  DD_REWARD_CLAIMED_TOPIC,
  SUMMARY,
} = require("../digitalDynamixRewards");
const { describeTransaction } = require("../txDescribe");

const WATCH = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const WFLR = "0x1d80c49bbbcd1c0911346656b529df9e5c2f783d";
const BULLNAMIX = "0x323fd098921acc708415e86f39473d59aac8bfd8";
const AZZERPARDI = "0xfda9dccded9970e4a0518cc4acce76d5346bcbbd";

console.log("digitalDynamixRewards tests");

function hubClaimLog(collectionAddress, tokenIdHex = "0x31774") {
  return {
    address: DD_NFT_REWARDS_CONTRACT,
    topics: [
      DD_REWARD_CLAIMED_TOPIC,
      `0x000000000000000000000000${WATCH.slice(2)}`,
      tokenIdHex,
      `0x000000000000000000000000${collectionAddress.slice(2)}`,
    ],
    data: "0x",
  };
}

{
  const receipt = { logs: [hubClaimLog(BULLNAMIX)] };
  const claims = parseRewardClaimsFromReceipt(receipt, WATCH);
  assert.strictEqual(claims.length, 1);
  assert.ok(claims[0].meta.name.includes("Bullnamix"));

  const tx = {
    from: WATCH,
    to: DD_NFT_REWARDS_CONTRACT,
    data: `0xddd5e1b20000000000000000000000000000000000000000000000000000000000031774000000000000000000000000${BULLNAMIX.slice(2)}`,
    value: 0n,
  };
  const result = describeDigitalDynamixNftReward({
    tx,
    receipt,
    watchAddress: WATCH,
    tokenTransfers: [
      {
        symbol: "WFLR",
        amount: "1",
        from: DD_NFT_REWARDS_CONTRACT,
        to: WATCH,
        contract: WFLR,
      },
    ],
  });
  assert.strictEqual(result.summary, SUMMARY);
  assert.match(result.detail, /Bullnamix/);
  assert.match(result.detail, /WFLR/);
}

{
  const receipt = { logs: [hubClaimLog(AZZERPARDI)] };
  const tx = {
    hash: "0xabc0000000000000000000000000000000000000000000000000000000000006",
    from: WATCH,
    to: DD_NFT_REWARDS_CONTRACT,
    data: `0xddd5e1b20000000000000000000000000000000000000000000000000000000000031774000000000000000000000000${AZZERPARDI.slice(2)}`,
    value: 0n,
  };
  const classified = describeTransaction({
    tx,
    receipt,
    watchAddress: WATCH,
    tokenTransfers: [
      {
        symbol: "WFLR",
        amount: "99",
        from: DD_NFT_REWARDS_CONTRACT,
        to: WATCH,
        contract: WFLR,
      },
    ],
  });
  assert.strictEqual(classified.summary, SUMMARY);
  assert.match(classified.detail, /Azzerpardi/i);
}

console.log("All digitalDynamixRewards tests passed.");