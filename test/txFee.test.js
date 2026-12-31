const assert = require("assert");
const { txFeeWei, watchPaidTxFee } = require("../txFee");

const watch = "0x" + "aa".repeat(20);

assert.strictEqual(
  txFeeWei({ gasPrice: 2n }, { gasUsed: 100n, effectiveGasPrice: 3n }),
  300n
);
assert.strictEqual(
  txFeeWei({ gasPrice: 5n }, { gasUsed: 10n }),
  50n
);
assert.strictEqual(watchPaidTxFee({ from: watch }, watch), true);
assert.strictEqual(watchPaidTxFee({ from: "0x" + "bb".repeat(20) }, watch), false);

console.log("txFee.test.js: all assertions passed");