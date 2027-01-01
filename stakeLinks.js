/** Flare Staking CLI / stake tool developer guide (linked from cross-chain & P-chain alerts). */
const FLARE_STAKE_TOOL_GUIDE_URL =
  "https://dev.flare.network/network/guides/using-flare-stake-tool";

const FLARE_PORTAL_URL = "https://portal.flare.network";

/** @deprecated use FLARE_STAKE_TOOL_GUIDE_URL */
const STAKE_TOOL = FLARE_STAKE_TOOL_GUIDE_URL;

function flarePortalLine() {
  return `ℹ️ Flare portal: ${FLARE_PORTAL_URL}`;
}

module.exports = {
  STAKE_TOOL,
  FLARE_STAKE_TOOL_GUIDE_URL,
  FLARE_PORTAL_URL,
  flarePortalLine,
};