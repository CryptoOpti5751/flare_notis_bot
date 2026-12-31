const assert = require("assert");
const {
  cChainTxUrl,
  pChainTxUrl,
  fAssetsTxUrl,
  primaryCChainTxExplorerUrl,
} = require("../explorerUrls");

const HASH = "0x" + "ab".repeat(32);

assert.strictEqual(
  cChainTxUrl(HASH),
  `https://flare-explorer.flare.network/tx/${HASH}`
);
assert.strictEqual(
  pChainTxUrl("2paS7Y4VfMDV"),
  "https://flare.space/dapp/p-chain-explorer/tx/2paS7Y4VfMDV"
);
assert.strictEqual(
  fAssetsTxUrl(HASH, "minting"),
  `https://flare.space/dapp/fassets-explorer/transactions/minting/${HASH}?network=flr`
);
assert.strictEqual(
  primaryCChainTxExplorerUrl(HASH, { category: "fasset_redeem" }),
  fAssetsTxUrl(HASH, "redemption")
);
assert.strictEqual(primaryCChainTxExplorerUrl(HASH, {}), cChainTxUrl(HASH));

console.log("explorerUrls.test.js: all assertions passed");