const assert = require("node:assert/strict");
const { ethers } = require("ethers");
const {
  parseFlareSystemRewardClaims,
  describeFlareSystemRewardClaim,
  augmentTokenTransfersWithFlareRewards,
  watchInitiatedRewardClaim,
  REWARD_MANAGER,
  VALIDATOR_REWARD_MANAGER,
} = require("../flareSystemRewards");
const { alertsForBlock } = require("../scan");
const { describeTransaction, collectCallSelectors } = require("../txDescribe");

const WATCH = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

function claimCalldata(selector, address) {
  return `${selector}000000000000000000000000${address.slice(2)}`;
}

const fspRewardIface = new ethers.Interface([
  "event RewardClaimed(address indexed beneficiary, address indexed rewardOwner, address indexed recipient, uint24 rewardEpochId, uint8 claimType, uint120 amount)",
]);

const validatorRewardIface = new ethers.Interface([
  "event RewardClaimed(address indexed beneficiary, address indexed sentTo, uint256 amount)",
]);

console.log("flareSystemRewards tests");

function sampleFspReceipt() {
  const logs = [
    fspRewardIface.encodeEventLog("RewardClaimed", [
      WATCH,
      WATCH,
      WATCH,
      447,
      3,
      22536081803824392385n,
    ]),
    fspRewardIface.encodeEventLog("RewardClaimed", [
      OTHER,
      WATCH,
      WATCH,
      460,
      3,
      1000000000000000000n,
    ]),
  ].map((encoded, i) => ({
    address: REWARD_MANAGER,
    topics: encoded.topics,
    data: encoded.data,
    logIndex: i,
  }));
  return { logs };
}

function sampleValidatorReceipt() {
  const encoded = validatorRewardIface.encodeEventLog("RewardClaimed", [
    WATCH,
    WATCH,
    ethers.parseEther("162.21"),
  ]);
  return {
    logs: [
      {
        address: VALIDATOR_REWARD_MANAGER,
        topics: encoded.topics,
        data: encoded.data,
        logIndex: 0,
      },
    ],
  };
}

{
  const parsed = parseFlareSystemRewardClaims(sampleFspReceipt(), WATCH);
  assert.ok(parsed.hasFsp);
  assert.strictEqual(parsed.fspEpochs.length, 2);
  assert.ok(parsed.fspTotalWei > 0n);
}

{
  const tx = {
    from: WATCH,
    to: REWARD_MANAGER,
    data: claimCalldata("0x8e33aba5", WATCH),
    value: 0n,
  };
  const receipt = sampleFspReceipt();
  const transfers = augmentTokenTransfersWithFlareRewards(receipt, WATCH, []);
  assert.strictEqual(transfers.length, 1);
  assert.strictEqual(transfers[0].symbol, "FLR");
  assert.strictEqual(transfers[0].to, WATCH);

  const activity = describeFlareSystemRewardClaim({
    tx,
    receipt,
    watchAddress: WATCH,
    selectors: collectCallSelectors(tx),
    tokenTransfers: transfers,
  });
  assert.strictEqual(activity.category, "fsp_reward_claim");
  assert.match(activity.summary, /FSP/i);
  assert.match(activity.detail, /epoch/);
}

{
  const tx = {
    from: WATCH,
    to: VALIDATOR_REWARD_MANAGER,
    data: claimCalldata("0xb2c12192", WATCH),
    value: 0n,
  };
  const receipt = sampleValidatorReceipt();
  const result = describeTransaction({
    tx,
    receipt,
    watchAddress: WATCH,
    tokenTransfers: augmentTokenTransfersWithFlareRewards(receipt, WATCH, []),
  });
  assert.strictEqual(result.category, "validator_staking_reward_claim");
  assert.match(result.summary, /Validator staking/i);
}

{
  assert.strictEqual(
    watchInitiatedRewardClaim(
      { from: WATCH, to: REWARD_MANAGER },
      WATCH
    ),
    true
  );
  const alerts = alertsForBlock({
    blockNumber: 1,
    block: {
      timestamp: 1,
      transactions: [
        {
          hash: "0xabc0000000000000000000000000000000000000000000000000000000000001",
          from: WATCH,
          to: REWARD_MANAGER,
          value: 0n,
          data: "0x8e33aba5",
        },
      ],
    },
    logs: [],
    internalItems: [],
    watches: [{ address: WATCH, chatId: 1 }],
  });
  assert.strictEqual(alerts.length, 1);
  assert.strictEqual(alerts[0].transfers.length, 0);
}

console.log("All flareSystemRewards tests passed.");