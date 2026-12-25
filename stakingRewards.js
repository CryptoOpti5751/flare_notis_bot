const { ethers } = require("ethers");

function rewardsDisabled(env = process.env) {
  const raw = String(env.VALIDATOR_STAKING_REWARDS_DISABLED ?? "").trim().toLowerCase();
  return raw === "1" || raw === "true";
}

function minClaimableWei(env = process.env) {
  const flr = String(env.VALIDATOR_STAKING_REWARD_MIN_FLR ?? "1").trim();
  try {
    return ethers.parseEther(flr);
  } catch {
    return ethers.parseEther("1");
  }
}

function rewardIncreaseStepWei(env = process.env) {
  const flr = String(env.VALIDATOR_STAKING_REWARD_STEP_FLR ?? "1").trim();
  try {
    return ethers.parseEther(flr);
  } catch {
    return ethers.parseEther("1");
  }
}

function rewardSnapshotKey(chatId, address) {
  return `stake:r1:${String(chatId).trim()}:${String(address).toLowerCase()}`;
}

function rewardBucket(claimableWei, stepWei) {
  const step = BigInt(stepWei);
  if (step <= 0n) {
    return String(claimableWei);
  }
  return String((BigInt(claimableWei) / step) * step);
}

/**
 * @returns {{ shouldAlert: boolean, claimableWei: bigint, bucket: string }}
 */
function diffValidatorRewardAlert(prevClaimableStr, claimableWei, env = process.env) {
  const min = minClaimableWei(env);
  const step = rewardIncreaseStepWei(env);
  const claimable = BigInt(claimableWei);
  if (claimable < min) {
    return { shouldAlert: false, claimableWei: claimable, bucket: "0" };
  }
  const bucket = rewardBucket(claimable, step);
  const prev = BigInt(prevClaimableStr || "0");
  const prevBucket = rewardBucket(prev, step);
  if (prevBucket === bucket && prev >= min) {
    return { shouldAlert: false, claimableWei: claimable, bucket };
  }
  return { shouldAlert: true, claimableWei: claimable, bucket };
}

function rewardNotificationId(chatId, address, bucket) {
  return `stake:r1:${String(chatId)}:${String(address).toLowerCase()}:${bucket}`;
}

module.exports = {
  rewardsDisabled,
  minClaimableWei,
  rewardIncreaseStepWei,
  rewardSnapshotKey,
  diffValidatorRewardAlert,
  rewardNotificationId,
};