const assert = require("assert");
const { formatTxExplorerLines } = require("../txDisplay");

const HASH = "0x" + "ab".repeat(32);

const lines = formatTxExplorerLines({ hash: HASH, activity: { summary: "test" } });
assert.strictEqual(lines[0], `🔗 Tx hash: ${HASH}`);
assert.ok(lines[1].startsWith("🔍 See on block explorer: "));
assert.ok(lines[1].includes(`https://flare-explorer.flare.network/tx/${HASH}`));

const fassetLines = formatTxExplorerLines({
  hash: HASH,
  activity: { category: "fasset_mint" },
});
assert.ok(fassetLines[1].includes("See on FAssets explorer"));
assert.ok(fassetLines[1].includes("/transactions/minting/"));

console.log("txDisplay.test.js: all assertions passed");