function toBigInt(value) {
  if (value == null) {
    return null;
  }
  try {
    return typeof value === "bigint" ? value : BigInt(value);
  } catch {
    return null;
  }
}

/**
 * Gas paid by the transaction sender (wei).
 * @param {object} tx
 * @param {object} receipt
 */
function txFeeWei(tx, receipt) {
  const gasUsed = toBigInt(receipt?.gasUsed);
  if (gasUsed == null || gasUsed <= 0n) {
    return null;
  }
  let gasPrice =
    toBigInt(receipt?.effectiveGasPrice) ??
    toBigInt(receipt?.gasPrice) ??
    toBigInt(tx?.gasPrice) ??
    toBigInt(tx?.maxFeePerGas);
  if (gasPrice == null || gasPrice < 0n) {
    return null;
  }
  return gasUsed * gasPrice;
}

function watchPaidTxFee(tx, watchAddress) {
  const from = tx?.from ? String(tx.from).toLowerCase() : "";
  const watch = watchAddress ? String(watchAddress).toLowerCase() : "";
  return Boolean(from && watch && from === watch);
}

module.exports = {
  txFeeWei,
  watchPaidTxFee,
};