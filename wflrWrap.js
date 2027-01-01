const { WFLR_ADDRESS } = require("./price");

/** Wrapped FLR `deposit()` — native FLR in, WFLR minted. */
const WFLR_DEPOSIT_SELECTOR = "0xd0e30db0";
/** Wrapped FLR `withdraw(uint256)` — WFLR burned, native FLR out. */
const WFLR_WITHDRAW_SELECTOR = "0x2e1a7d4d";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

const WRAP_SUMMARY = "FLR wrapped into wFLR";
const UNWRAP_SUMMARY = "wFLR unwrapped into FLR";

function normalizeAddress(addr) {
  if (!addr) return null;
  return addr.toLowerCase();
}

function isWflrTransfer(transfer) {
  if (!transfer) return false;
  if (transfer.symbol === "WFLR") return true;
  return normalizeAddress(transfer.contract) === WFLR_ADDRESS;
}

/**
 * @param {string[]} selectors first calldata selectors on the tx
 * @returns {{ category: string, summary: string, detail: string } | null}
 */
function describeWflrWrap({ tx, selectors, watchAddress, tokenTransfers }) {
  if (normalizeAddress(tx?.to) !== WFLR_ADDRESS) {
    return null;
  }
  if (!selectors?.includes(WFLR_DEPOSIT_SELECTOR)) {
    return null;
  }

  const watch = normalizeAddress(watchAddress);
  if (normalizeAddress(tx?.from) !== watch) {
    return null;
  }

  const sentFlr = (tokenTransfers || []).filter(
    (t) => t.from === watch && t.symbol === "FLR"
  );
  const receivedWflr = (tokenTransfers || []).filter(
    (t) => t.to === watch && isWflrTransfer(t)
  );

  if (!sentFlr.length || !receivedWflr.length) {
    return null;
  }

  const paid = sentFlr.map((t) => `${t.amount} FLR`).join(", ");
  const got = receivedWflr.map((t) => `${t.amount} wFLR`).join(", ");

  return {
    category: "wflr_wrap",
    summary: WRAP_SUMMARY,
    detail: `Wrapped ${paid} → ${got}`,
  };
}

function isBurnAddress(addr) {
  const a = normalizeAddress(addr);
  return a === ZERO_ADDRESS || a === WFLR_ADDRESS;
}

/**
 * @param {string[]} selectors first calldata selectors on the tx
 * @returns {{ category: string, summary: string, detail: string } | null}
 */
function describeWflrUnwrap({ tx, selectors, watchAddress, tokenTransfers }) {
  if (normalizeAddress(tx?.to) !== WFLR_ADDRESS) {
    return null;
  }
  if (!selectors?.includes(WFLR_WITHDRAW_SELECTOR)) {
    return null;
  }

  const watch = normalizeAddress(watchAddress);
  if (normalizeAddress(tx?.from) !== watch) {
    return null;
  }

  const sentWflr = (tokenTransfers || []).filter(
    (t) => t.from === watch && isWflrTransfer(t) && isBurnAddress(t.to)
  );
  if (!sentWflr.length) {
    return null;
  }

  const receivedFlr = (tokenTransfers || []).filter(
    (t) => t.to === watch && t.symbol === "FLR"
  );

  const wflrLabel = sentWflr.map((t) => `${t.amount} wFLR`).join(", ");
  const flrLabel =
    receivedFlr.length > 0
      ? receivedFlr.map((t) => `${t.amount} FLR`).join(", ")
      : sentWflr.map((t) => `${t.amount} FLR`).join(", ");

  return {
    category: "wflr_unwrap",
    summary: UNWRAP_SUMMARY,
    detail: `Unwrapped ${wflrLabel} → ${flrLabel}`,
  };
}

module.exports = {
  WFLR_DEPOSIT_SELECTOR,
  WFLR_WITHDRAW_SELECTOR,
  WRAP_SUMMARY,
  UNWRAP_SUMMARY,
  /** @deprecated Use WRAP_SUMMARY */
  SUMMARY: WRAP_SUMMARY,
  describeWflrWrap,
  describeWflrUnwrap,
};