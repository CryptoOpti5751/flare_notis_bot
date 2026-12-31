const { ethers } = require("ethers");

/** Serialize SDK balance object for JSON storage. */
function snapshotFromBalance(balance) {
  return {
    availableOnC: String(balance.availableOnC),
    availableOnP: String(balance.availableOnP),
    stakedOnP: String(balance.stakedOnP ?? 0),
    notImportedToC: String(balance.notImportedToC),
    notImportedToP: String(balance.notImportedToP),
  };
}

function parseSnapshot(raw) {
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      parsed.availableOnC != null &&
      parsed.notImportedToP != null &&
      parsed.notImportedToC != null
    ) {
      return parsed;
    }
  } catch {
    /* invalid */
  }
  return null;
}

function bn(value) {
  return BigInt(String(value || "0"));
}

function minBig(a, b) {
  return a < b ? a : b;
}

/**
 * Derive cross-chain alert events from balance snapshots.
 * @param {object|null} prev - previous snapshot from snapshotFromBalance
 * @param {object} next - current snapshot
 * @param {{ alertExistingStuck?: boolean }} options
 */
function diffCrossChainEvents(prev, next, options = {}) {
  const events = [];
  const alertExistingStuck = options.alertExistingStuck !== false;

  const stuckP = bn(next.notImportedToP);
  const stuckC = bn(next.notImportedToC);
  const prevStuckP = prev ? bn(prev.notImportedToP) : 0n;
  const prevStuckC = prev ? bn(prev.notImportedToC) : 0n;

  if (prev) {
    const deltaStuckP = stuckP - prevStuckP;
    if (deltaStuckP > 0n) {
      events.push({ type: "P1", amountWei: deltaStuckP, stuckWei: stuckP });
    }
    const clearedP = prevStuckP - stuckP;
    const deltaAvailP = bn(next.availableOnP) - bn(prev.availableOnP);
    const deltaAvailC = bn(next.availableOnC) - bn(prev.availableOnC);
    if (clearedP > 0n && deltaAvailP > 0n) {
      events.push({
        type: "P2",
        amountWei: minBig(clearedP, deltaAvailP),
      });
    } else if (deltaAvailP > 0n && deltaAvailC < 0n) {
      // Export + import can finish between polls without notImportedToP ever rising.
      events.push({
        type: "P2",
        amountWei: minBig(-deltaAvailC, deltaAvailP),
      });
    }

    const deltaStuckC = stuckC - prevStuckC;
    if (deltaStuckC > 0n) {
      events.push({ type: "P3", amountWei: deltaStuckC, stuckWei: stuckC });
    }
    const clearedC = prevStuckC - stuckC;
    if (clearedC > 0n && deltaAvailC > 0n) {
      events.push({
        type: "P4",
        amountWei: minBig(clearedC, deltaAvailC),
      });
    } else if (deltaAvailC > 0n && deltaAvailP < 0n) {
      events.push({
        type: "P4",
        amountWei: minBig(deltaAvailC, -deltaAvailP),
      });
    }
  } else if (alertExistingStuck) {
    if (stuckP > 0n) {
      events.push({ type: "P5", lane: "c_to_p", amountWei: stuckP });
    }
    if (stuckC > 0n) {
      events.push({ type: "P5", lane: "p_to_c", amountWei: stuckC });
    }
  }

  if (prev) {
    const hasP1 = events.some((event) => event.type === "P1");
    const hasP3 = events.some((event) => event.type === "P3");
    if (stuckP > 0n && prevStuckP === 0n && !hasP1) {
      events.push({ type: "P5", lane: "c_to_p", amountWei: stuckP });
    }
    if (stuckC > 0n && prevStuckC === 0n && !hasP3) {
      events.push({ type: "P5", lane: "p_to_c", amountWei: stuckC });
    }
  }

  return events;
}

function formatFlrWei(wei) {
  const formatted = ethers.formatEther(wei);
  const trimmed = formatted.replace(/\.?0+$/, "");
  return trimmed.includes(".") ? trimmed : formatted.split(".")[0];
}

function notificationId({ type, chatId, address, amountWei, lane, stuckWei }) {
  const addr = String(address).toLowerCase();
  const parts = ["cross", String(type).toLowerCase(), String(chatId), addr];
  if (lane) {
    parts.push(lane);
  }
  if (type === "P1" || type === "P3") {
    parts.push(String(stuckWei ?? amountWei));
  } else {
    parts.push(String(amountWei));
  }
  return parts.join(":");
}

module.exports = {
  snapshotFromBalance,
  parseSnapshot,
  diffCrossChainEvents,
  formatFlrWei,
  notificationId,
};