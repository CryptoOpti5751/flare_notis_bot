const assert = require("assert");
const { ethers } = require("ethers");
const { describeFAssetActivity, ASSET_MANAGER_FXRP } = require("../fassetsDescribe");

const WATCH = "0x" + "cc".repeat(20);
const FXRP = "0xad552a648c74d49e10027ab8a618a3ad4901c5be";
const ZERO = "0x0000000000000000000000000000000000000000";

const assetManagerIface = new ethers.Interface([
  "event DirectMintingExecuted(address recipient, uint256 valueUBA, uint256 feeUBA)",
  "event RedemptionRequested(address redeemer, string underlyingAddressString, uint256 paymentAddress, uint256 valueUBA, uint256 feeUBA, uint256 firstUnderlyingBlock, uint256 lastUnderlyingBlock, uint256 lastUnderlyingTimestamp, uint256 redemptionTicketId)",
]);

function logForEvent(eventName, args) {
  const parsed = assetManagerIface.encodeEventLog(eventName, args);
  return {
    address: ASSET_MANAGER_FXRP,
    topics: parsed.topics,
    data: parsed.data,
  };
}

const directMintLog = logForEvent("DirectMintingExecuted", [WATCH, 1_000_000n, 0n]);
const mintActivity = describeFAssetActivity({
  tx: { from: WATCH, to: ASSET_MANAGER_FXRP, data: "0xd1b72531" + "00".repeat(8) },
  receipt: { logs: [directMintLog] },
  watchAddress: WATCH,
  tokenTransfers: [{ symbol: "FXRP", contract: FXRP, from: ZERO, to: WATCH, amount: "1" }],
});
assert.strictEqual(mintActivity?.category, "fasset_mint");
assert.strictEqual(mintActivity?.explorerPath, "minting");

const redeemLog = logForEvent("RedemptionRequested", [
  WATCH,
  "rTest",
  0n,
  100n,
  0n,
  0n,
  0n,
  0n,
  1n,
]);
const redeemActivity = describeFAssetActivity({
  tx: { from: WATCH, to: ASSET_MANAGER_FXRP, data: "0x99646d1c" + "00".repeat(8) },
  receipt: { logs: [redeemLog] },
  watchAddress: WATCH,
  tokenTransfers: [],
});
assert.strictEqual(redeemActivity?.category, "fasset_redeem");
assert.strictEqual(redeemActivity?.explorerPath, "redemption");

console.log("fassetsDescribe.test.js: all assertions passed");