const FLARE_PORTAL_URL = "https://portal.flare.network";

/** @deprecated use FLARE_PORTAL_URL — kept for callers that imported STAKE_TOOL */
const STAKE_TOOL = FLARE_PORTAL_URL;

function flarePortalLine() {
  return `ℹ️ Flare portal: ${FLARE_PORTAL_URL}`;
}

module.exports = {
  STAKE_TOOL,
  FLARE_PORTAL_URL,
  flarePortalLine,
};