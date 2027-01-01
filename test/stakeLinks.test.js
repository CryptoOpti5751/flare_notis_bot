const assert = require("assert");
const { formatCrossChainAlert } = require("../crossChainMessages");
const { formatStakeAlert } = require("../stakeMessages");
const { FLARE_PORTAL_URL, FLARE_STAKE_TOOL_GUIDE_URL } = require("../stakeLinks");

const watch = { address: "0x" + "11".repeat(20), nickname: "mine" };

{
  const msg = formatCrossChainAlert({
    event: { type: "P2", amountWei: 1_000_000_000_000_000_000n },
    watch,
    pAddress: "P-addr",
  });
  assert.ok(msg.includes(FLARE_STAKE_TOOL_GUIDE_URL));
  assert.ok(msg.includes(FLARE_PORTAL_URL));
}

{
  const msg = formatStakeAlert({
    event: { type: "S6", amountWei: 2_000_000_000_000_000_000n },
    watch,
    pAddress: null,
  });
  assert.ok(msg.includes(FLARE_STAKE_TOOL_GUIDE_URL));
  assert.ok(msg.includes(FLARE_PORTAL_URL));
}

console.log("stakeLinks.test.js: all assertions passed");