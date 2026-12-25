const { formatFlrWei } = require("./crossChainDiff");

function bn(value) {
  return BigInt(String(value || "0"));
}

function serializeStakes(stakes) {
  if (!stakes || !stakes.length) {
    return { activeTxIds: [], byTxId: {} };
  }
  const byTxId = {};
  const activeTxIds = [];
  for (const stake of stakes) {
    const txId = String(stake.txId);
    activeTxIds.push(txId);
    byTxId[txId] = {
      txId,
      nodeId: String(stake.nodeId),
      amount: String(stake.amount),
      startTime: String(stake.startTime),
      endTime: String(stake.endTime),
      type: String(stake.type),
    };
  }
  activeTxIds.sort();
  return { activeTxIds, byTxId };
}

function parseStakeSnapshot(raw) {
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw);
    if (parsed && parsed.stakedOnP != null) {
      return parsed;
    }
  } catch {
    /* invalid */
  }
  return null;
}

function mergeStakeIntoBalanceSnap(balanceSnap, stakes, extra = {}) {
  const stakePart = serializeStakes(stakes);
  return {
    ...balanceSnap,
    activeTxIds: stakePart.activeTxIds,
    stakesByTxId: stakePart.byTxId,
    unlockedAt: extra.unlockedAt ?? null,
    s6NotifiedAt: extra.s6NotifiedAt ?? null,
  };
}

function minStakeDeltaWei(env = process.env) {
  const flr = Number(env.STAKE_DELTA_MIN_FLR || 1);
  if (!Number.isFinite(flr) || flr <= 0) {
    return 1n * 10n ** 18n;
  }
  return BigInt(Math.floor(flr * 1e9)) * 10n ** 9n;
}

function s6NudgeAfterMs(env = process.env) {
  const days = Number(env.STAKE_UNLOCKED_NUDGE_DAYS || 3);
  if (!Number.isFinite(days) || days <= 0) {
    return 3 * 24 * 60 * 60 * 1000;
  }
  return days * 24 * 60 * 60 * 1000;
}

function minAvailableOnPWei(env = process.env) {
  const flr = Number(env.STAKE_UNLOCKED_MIN_FLR_ON_P || 10);
  if (!Number.isFinite(flr) || flr <= 0) {
    return 10n * 10n ** 18n;
  }
  return BigInt(Math.floor(flr * 1e9)) * 10n ** 9n;
}

/**
 * @param {object|null} prev - merged snapshot
 * @param {object} next - merged snapshot
 * @param {{ nowMs?: number }} options
 */
function diffStakeEvents(prev, next, options = {}) {
  const events = [];
  const nowMs = options.nowMs ?? Date.now();
  const minDelta = minStakeDeltaWei();

  if (prev) {
    const prevIds = new Set(prev.activeTxIds || []);
    for (const txId of next.activeTxIds || []) {
      if (!prevIds.has(txId)) {
        const stake = (next.stakesByTxId || {})[txId];
        events.push({ type: "S3", txId, stake });
      }
    }

    const prevStaked = bn(prev.stakedOnP);
    const nextStaked = bn(next.stakedOnP);
    if (prevStaked > nextStaked && prevStaked - nextStaked >= minDelta) {
      events.push({
        type: "S4",
        amountWei: prevStaked - nextStaked,
        availableOnP: bn(next.availableOnP),
      });
    }
  }

  const unlockedAt =
    events.some((event) => event.type === "S4") && prev
      ? nowMs
      : prev?.unlockedAt ?? next.unlockedAt ?? null;

  if (unlockedAt) {
    const avail = bn(next.availableOnP);
    const minAvail = minAvailableOnPWei();
    const nudgeAfter = s6NudgeAfterMs();
    const already = next.s6NotifiedAt || prev?.s6NotifiedAt;
    if (
      avail >= minAvail &&
      nowMs - Number(unlockedAt) >= nudgeAfter &&
      (!already || nowMs - Number(already) >= nudgeAfter)
    ) {
      events.push({
        type: "S6",
        amountWei: avail,
        unlockedAt: Number(unlockedAt),
      });
    }
  }

  return { events, unlockedAt };
}

function stakeNotificationId({ type, chatId, address, txId, amountWei, unlockedAt }) {
  const addr = String(address).toLowerCase();
  const parts = ["stake", String(type).toLowerCase(), String(chatId), addr];
  if (txId) {
    parts.push(String(txId));
  } else if (type === "S6" && unlockedAt) {
    const period = s6NudgeAfterMs();
    parts.push(`p${Math.floor(Number(unlockedAt) / period)}`);
  } else {
    parts.push(String(amountWei));
  }
  return parts.join(":");
}

module.exports = {
  serializeStakes,
  parseStakeSnapshot,
  mergeStakeIntoBalanceSnap,
  diffStakeEvents,
  stakeNotificationId,
  minStakeDeltaWei,
  formatFlrWei,
};