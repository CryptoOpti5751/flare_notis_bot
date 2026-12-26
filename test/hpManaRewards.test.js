const assert = require("assert");
const {
  describeHpManaWflrReward,
  HP_MANA_REWARD_SELECTOR,
  SUMMARY,
} = require("../hpManaRewards");

const CONTRACT = "0xcb35b91a9f9b43d692537ccc528ebffc885603e8";
const WATCH = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

console.log("hpManaRewards tests");

{
  const result = describeHpManaWflrReward({
    tx: { to: CONTRACT, data: HP_MANA_REWARD_SELECTOR + "0".repeat(8) },
    selectors: [HP_MANA_REWARD_SELECTOR],
    watchAddress: WATCH,
    tokenTransfers: [
      {
        symbol: "WFLR",
        amount: "11.4662976",
        from: CONTRACT,
        to: WATCH,
        contract: "0x1d80c49bbbcd1c0911346656b529df9e5c2f783d",
      },
    ],
  });
  assert.strictEqual(result.category, "hp_mana_reward_claim");
  assert.strictEqual(result.summary, SUMMARY);
  assert.ok(result.detail.includes("11.4662976"));
}

console.log("All hpManaRewards tests passed.");