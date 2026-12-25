const { ethers } = require("ethers");

/** Flare FSP RewardManager (delegation / policy / bond delegation rewards). */
const REWARD_MANAGER = "0xc8f55c5aa2c752ee285bd872855c749f4ee6239b";
/** Flare ValidatorRewardManager (P-chain staking rewards claimed on C-chain). */
const VALIDATOR_REWARD_MANAGER = "0xc0cf3aaf93bd978c5bc662564aa73e331f2ec0b5";

const FSP_CLAIM_SELECTORS = new Set([
  "0x8e33aba5", // claim(rewardOwner, recipient, epochId, wrap, proofs[])
  "0x15f253fb", // autoClaim
  "0xaa145443", // claimProxy
]);

const VALIDATOR_CLAIM_SELECTORS = new Set(["0xb2c12192"]); // claim(owner, recipient, epochId, wrap)

const REWARD_CLAIM_CONTRACTS = new Set([
  REWARD_MANAGER,
  VALIDATOR_REWARD_MANAGER,
]);

const fspRewardIface = new ethers.Interface([
  "event RewardClaimed(address indexed beneficiary, address indexed rewardOwner, address indexed recipient, uint24 rewardEpochId, uint8 claimType, uint120 amount)",
]);

const validatorRewardIface = new ethers.Interface([
  "event RewardClaimed(address indexed beneficiary, address indexed sentTo, uint256 amount)",
]);

function normalizeAddress(addr) {
  if (!addr) return null;
  return addr.toLowerCase();
}

function isRewardClaimContract(address) {
  const addr = normalizeAddress(address);
  return addr != null && REWARD_CLAIM_CONTRACTS.has(addr);
}

/**
 * Sum FSP / validator RewardClaimed log amounts paid to `watchAddress`.
 */
function parseFlareSystemRewardClaims(receipt, watchAddress) {
  const watch = normalizeAddress(watchAddress);
  if (!receipt?.logs?.length || !watch) {
    return {
      fspEpochs: [],
      fspTotalWei: 0n,
      validatorTotalWei: 0n,
      hasFsp: false,
      hasValidator: false,
    };
  }

  const fspEpochs = [];
  let fspTotalWei = 0n;
  let validatorTotalWei = 0n;

  for (const log of receipt.logs) {
    const emitter = normalizeAddress(log.address);
    if (emitter === REWARD_MANAGER) {
      try {
        const parsed = fspRewardIface.parseLog(log);
        if (parsed?.name !== "RewardClaimed") continue;
        const recipient = normalizeAddress(parsed.args.recipient);
        const rewardOwner = normalizeAddress(parsed.args.rewardOwner);
        if (recipient !== watch && rewardOwner !== watch) continue;
        if (recipient === watch) {
          fspTotalWei += BigInt(parsed.args.amount);
          fspEpochs.push(Number(parsed.args.rewardEpochId));
        }
      } catch {
        /* not FSP RewardClaimed */
      }
      continue;
    }
    if (emitter === VALIDATOR_REWARD_MANAGER) {
      try {
        const parsed = validatorRewardIface.parseLog(log);
        if (parsed?.name !== "RewardClaimed") continue;
        const sentTo = normalizeAddress(parsed.args.sentTo);
        const beneficiary = normalizeAddress(parsed.args.beneficiary);
        if (sentTo !== watch && beneficiary !== watch) continue;
        if (sentTo === watch) {
          validatorTotalWei += BigInt(parsed.args.amount);
        }
      } catch {
        /* not validator RewardClaimed */
      }
    }
  }

  return {
    fspEpochs,
    fspTotalWei,
    validatorTotalWei,
    hasFsp: fspTotalWei > 0n,
    hasValidator: validatorTotalWei > 0n,
  };
}

function formatEpochRange(epochs) {
  if (!epochs.length) return null;
  const min = Math.min(...epochs);
  const max = Math.max(...epochs);
  if (min === max) return `epoch ${min}`;
  return `epochs ${min}–${max}`;
}

/**
 * Append synthetic native FLR rows for reward claims (for alert amounts / USD).
 */
function augmentTokenTransfersWithFlareRewards(receipt, watchAddress, tokenTransfers) {
  const watch = normalizeAddress(watchAddress);
  const out = Array.isArray(tokenTransfers) ? [...tokenTransfers] : [];
  const parsed = parseFlareSystemRewardClaims(receipt, watch);
  const addNative = (amountWei) => {
    if (amountWei <= 0n) return;
    const amount = ethers.formatEther(amountWei);
    const duplicate = out.some(
      (t) =>
        t.symbol === "FLR" &&
        t.to === watch &&
        t.amount === amount &&
        !t.contract
    );
    if (duplicate) return;
    out.push({
      symbol: "FLR",
      amount,
      from: REWARD_MANAGER,
      to: watch,
    });
  };

  if (parsed.hasFsp) {
    addNative(parsed.fspTotalWei);
  }
  if (parsed.hasValidator) {
    out.push({
      symbol: "FLR",
      amount: ethers.formatEther(parsed.validatorTotalWei),
      from: VALIDATOR_REWARD_MANAGER,
      to: watch,
    });
  }
  return out;
}

function watchInitiatedRewardClaim(tx, watchAddress) {
  const watch = normalizeAddress(watchAddress);
  const to = normalizeAddress(tx?.to);
  if (!watch || !to || !isRewardClaimContract(to)) {
    return false;
  }
  return normalizeAddress(tx.from) === watch;
}

/**
 * @returns {{ category: string, summary: string, detail?: string, protocol?: string } | null}
 */
function describeFlareSystemRewardClaim({
  tx,
  receipt,
  watchAddress,
  selectors,
  tokenTransfers,
}) {
  const watch = normalizeAddress(watchAddress);
  const to = normalizeAddress(tx?.to);
  const selectorList = selectors || [];
  const claims = parseFlareSystemRewardClaims(receipt, watch);

  const fspByLogs = claims.hasFsp;
  const validatorByLogs = claims.hasValidator;
  const fspByCall =
    to === REWARD_MANAGER &&
    selectorList.some((s) => FSP_CLAIM_SELECTORS.has(s)) &&
    watchInitiatedRewardClaim(tx, watch);
  const validatorByCall =
    to === VALIDATOR_REWARD_MANAGER &&
    selectorList.some((s) => VALIDATOR_CLAIM_SELECTORS.has(s)) &&
    watchInitiatedRewardClaim(tx, watch);

  if (validatorByLogs || validatorByCall) {
    const amount =
      claims.validatorTotalWei > 0n
        ? ethers.formatEther(claims.validatorTotalWei)
        : flrReceivedFromTransfers(tokenTransfers, watch);
    const detail = amount ? `Received ${amount} FLR` : undefined;
    return {
      category: "validator_staking_reward_claim",
      summary: "Validator staking rewards claim",
      detail,
      protocol: "Flare",
    };
  }

  if (fspByLogs || fspByCall) {
    const epochLabel = formatEpochRange(claims.fspEpochs);
    const amount =
      claims.fspTotalWei > 0n
        ? ethers.formatEther(claims.fspTotalWei)
        : flrReceivedFromTransfers(tokenTransfers, watch);
    let detail;
    if (amount && epochLabel) {
      detail = `Received ${amount} FLR (${epochLabel})`;
    } else if (amount) {
      detail = `Received ${amount} FLR`;
    } else if (epochLabel) {
      detail = epochLabel;
    }
    return {
      category: "fsp_reward_claim",
      summary: "FSP / delegation rewards claim",
      detail,
      protocol: "Flare",
    };
  }

  return null;
}

function flrReceivedFromTransfers(tokenTransfers, watch) {
  const rows = (tokenTransfers || []).filter(
    (t) => t.symbol === "FLR" && t.to === watch
  );
  if (!rows.length) return null;
  let sum = 0;
  for (const row of rows) {
    const n = Number(row.amount);
    if (Number.isFinite(n)) sum += n;
  }
  if (sum <= 0) return null;
  return String(sum);
}

module.exports = {
  REWARD_MANAGER,
  VALIDATOR_REWARD_MANAGER,
  FSP_CLAIM_SELECTORS,
  VALIDATOR_CLAIM_SELECTORS,
  REWARD_CLAIM_CONTRACTS,
  isRewardClaimContract,
  parseFlareSystemRewardClaims,
  augmentTokenTransfersWithFlareRewards,
  watchInitiatedRewardClaim,
  describeFlareSystemRewardClaim,
  formatEpochRange,
};