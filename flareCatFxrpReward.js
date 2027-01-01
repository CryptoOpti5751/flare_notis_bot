const { FXRP_ADDRESS } = require("./price");

/** FlareCat reward distributor (FXRP payouts to holders). */
const FLARECAT_FXRP_SENDER = "0xdf95863501463cf216f51f1d3cfaae64b9efb967";

const SUMMARY = "FXRP reward from FlareCat";

function normalizeAddress(addr) {
  if (!addr) return null;
  return addr.toLowerCase();
}

function isFxrpTransfer(transfer) {
  if (!transfer) return false;
  if (transfer.symbol === "FXRP") return true;
  return normalizeAddress(transfer.contract) === FXRP_ADDRESS;
}

/**
 * @returns {{ category: string, summary: string } | null}
 */
function describeFlareCatFxrpReward({ watchAddress, tokenTransfers }) {
  const watch = normalizeAddress(watchAddress);
  const sender = FLARECAT_FXRP_SENDER;

  const flareCatFxrpReceived = (tokenTransfers || []).filter(
    (t) =>
      isFxrpTransfer(t) &&
      normalizeAddress(t.from) === sender &&
      normalizeAddress(t.to) === watch
  );

  if (!flareCatFxrpReceived.length) {
    return null;
  }

  return {
    category: "flarecat_fxrp_reward",
    summary: SUMMARY,
  };
}

module.exports = {
  FLARECAT_FXRP_SENDER,
  SUMMARY,
  describeFlareCatFxrpReward,
};