const assert = require("node:assert/strict");
const {
  collapseInternalTransferAlerts,
  INTERNAL_TRANSFER_SUMMARY,
  MERGED_ALERT_DEDUPE_KEY,
} = require("../internalTransferAlerts");
const { formatAlertMessage } = require("../notify");

const CHAT = "1";
const A = "0x776e3cc00a9471bf071a8c798fdc0671c6e5ed37";
const B = "0x77e45b1034b32f05f60f0df9d7182633f1f621ee";
const TX = "0x" + "cc".repeat(32);

console.log("internalTransferAlerts tests");

{
  const tx = { hash: TX, from: A, to: "0x1502fa4be69d526124d453619276faccab275d3d" };
  const transfer = {
    kind: "erc20",
    from: A,
    to: B,
    contract: "0x1502fa4be69d526124d453619276faccab275d3d",
    symbol: "WETH",
    amount: "0.01",
  };
  const alerts = collapseInternalTransferAlerts(
    [
      {
        watch: { chatId: CHAT, address: A, nickname: "OG Bifrost" },
        txHash: TX,
        tx,
        transfers: [transfer],
      },
      {
        watch: { chatId: CHAT, address: B, nickname: "Main Trading" },
        txHash: TX,
        tx,
        transfers: [transfer],
      },
    ],
  [
      { chatId: CHAT, address: A, nickname: "OG Bifrost" },
      { chatId: CHAT, address: B, nickname: "Main Trading" },
    ]
  );
  assert.strictEqual(alerts.length, 1);
  assert.strictEqual(alerts[0].internalMerge, true);
  assert.strictEqual(alerts[0].watch.address, A);
}

{
  const text = formatAlertMessage({
    activity: { summary: INTERNAL_TRANSFER_SUMMARY },
    tokenTransfers: [
      {
        symbol: "WETH",
        amount: "0.01",
        from: A,
        to: B,
        contract: "0x1502fa4be69d526124d453619276faccab275d3d",
      },
    ],
    watch: { address: A, nickname: "OG Bifrost" },
    chatWatches: [
      { address: A, nickname: "OG Bifrost" },
      { address: B, nickname: "Main Trading" },
    ],
    internalWalletTransfer: true,
    tx: { hash: TX, from: A, to: "0x1502fa4be69d526124d453619276faccab275d3d" },
    receipt: { gasUsed: 100_000n, effectiveGasPrice: 25n * 10n ** 9n },
    blockTimestamp: 1_700_000_000,
    prices: new Map(),
    flrPriceInfo: { price: 0.02, currency: "usd", source: "ftso" },
    currency: "usd",
  });
  assert.ok(text.includes(INTERNAL_TRANSFER_SUMMARY));
  assert.ok(text.includes("Transferred 0.01 WETH"));
  assert.ok(text.includes("OG Bifrost"));
  assert.ok(text.includes("Main Trading"));
  assert.ok(text.includes("Fee paid"));
  assert.ok(text.includes("paid by"));
  assert.ok(!text.includes("Received 0.01"));
}

assert.strictEqual(typeof MERGED_ALERT_DEDUPE_KEY, "string");

console.log("All internalTransferAlerts tests passed.");