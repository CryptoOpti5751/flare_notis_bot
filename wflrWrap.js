const { WFLR_ADDRESS } = require("./price");

/** Wrapped FLR `deposit()` — native FLR in, WFLR minted. */
const WFLR_DEPOSIT_SELECTOR = "0xd0e30db0";

const SUMMARY = "FLR wrapped into wFLR";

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
    summary: SUMMARY,
    detail: `Wrapped ${paid} → ${got}`,
  };
}

module.exports = {
  WFLR_DEPOSIT_SELECTOR,
  SUMMARY,
  describeWflrWrap,
};