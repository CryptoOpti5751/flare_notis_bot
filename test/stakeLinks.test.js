const assert = require("assert");
const { formatCrossChainAlert } = require("../crossChainMessages");
const { formatStakeAlert, formatValidatorRewardAlert } = require("../stakeMessages");
const { FLARE_PORTAL_URL } = require("../stakeLinks");

const watch = { address: "0x" + "11".repeat(20), nickname: "mine" };
const GUIDE_HOST = "dev.flare.network/network/guides/using-flare-stake-tool";

{
  const msg = formatCrossChainAlert({
    event: { type: "P2", amountWei: 1_000_000_000_000_000_000n },
    watch,
    pAddress: "P-addr",
  });
  assert.ok(msg.includes(FLARE_PORTAL_URL));
  assert.ok(!msg.includes(GUIDE_HOST), "CLI guide link removed");
}

{
  const msg = formatStakeAlert({
    event: { type: "S6", amountWei: 2_000_000_000_000_000_000n },
    watch,
    pAddress: null,
  });
  assert.ok(msg.includes(FLARE_PORTAL_URL));
  assert.ok(!msg.includes(GUIDE_HOST));
}

{
  const msg = formatValidatorRewardAlert({
    watch,
    claimableWei: 3_500_000_000_000_000_000n,
  });
  assert.ok(msg.includes(FLARE_PORTAL_URL));
  assert.ok(!msg.includes(GUIDE_HOST));
}

console.log("stakeLinks.test.js: all assertions passed");