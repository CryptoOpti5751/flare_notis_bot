const assert = require("assert");
const {
  describeHpManaWflrReward,
  HP_MANA_REWARD_SELECTOR,
  SUMMARY,
} = require("../hpManaRewards");
const { describeTransaction } = require("../txDescribe");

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

if (process.env.FLARE_RPC_URL) {
  const { getProvider } = require("../chain");
  const { collectTokenTransfers } = require("../txParse");
  (async () => {
    const hash =
      "0xabc0000000000000000000000000000000000000000000000000000000000005";
    const p = getProvider();
    const tx = await p.getTransaction(hash);
    const receipt = await p.getTransactionReceipt(hash);
    const tokenTransfers = await collectTokenTransfers(p, tx, receipt, WATCH);
    const result = describeTransaction({
      tx,
      receipt,
      watchAddress: WATCH,
      tokenTransfers,
    });
    assert.strictEqual(result.category, "hp_mana_reward_claim");
    assert.strictEqual(result.summary, SUMMARY);
    console.log("on-chain hp/mana reward fixture ok");
    console.log("All hpManaRewards tests passed.");
  })().catch((err) => {
    console.error(err);
    process.exit(1);
  });
} else {
  console.log(
    "All hpManaRewards tests passed (unit only; set FLARE_RPC_URL for on-chain)."
  );
}