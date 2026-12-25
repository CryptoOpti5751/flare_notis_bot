const assert = require("assert");
const { ethers } = require("ethers");
const {
  diffValidatorRewardAlert,
  rewardNotificationId,
  minClaimableWei,
} = require("../stakingRewards");

function main() {
  const min = minClaimableWei({ VALIDATOR_STAKING_REWARD_MIN_FLR: "2" });
  assert.strictEqual(min, ethers.parseEther("2"));

  const one = ethers.parseEther("1");
  const three = ethers.parseEther("3");
  const five = ethers.parseEther("5");

  let r = diffValidatorRewardAlert("0", three, {
    VALIDATOR_STAKING_REWARD_MIN_FLR: "2",
    VALIDATOR_STAKING_REWARD_STEP_FLR: "1",
  });
  assert.strictEqual(r.shouldAlert, true);

  r = diffValidatorRewardAlert(String(three), ethers.parseEther("3.2"), {
    VALIDATOR_STAKING_REWARD_MIN_FLR: "2",
    VALIDATOR_STAKING_REWARD_STEP_FLR: "1",
  });
  assert.strictEqual(r.shouldAlert, false);

  r = diffValidatorRewardAlert(String(three), ethers.parseEther("4.1"), {
    VALIDATOR_STAKING_REWARD_MIN_FLR: "2",
    VALIDATOR_STAKING_REWARD_STEP_FLR: "1",
  });
  assert.strictEqual(r.shouldAlert, true);

  assert.strictEqual(r.shouldAlert, true);
  assert.ok(rewardNotificationId("1", "0x" + "ab".repeat(20), "4").includes("stake:r1"));

  r = diffValidatorRewardAlert("0", one, { VALIDATOR_STAKING_REWARD_MIN_FLR: "2" });
  assert.strictEqual(r.shouldAlert, false);

  console.log("stakingRewards.test.js: all assertions passed");
}

try {
  main();
} catch (err) {
  console.error(err);
  process.exit(1);
}