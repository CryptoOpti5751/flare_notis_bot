const assert = require("assert");
const { openStore } = require("../db");
const {
  deliverAlert,
  sendWithRetry,
  formatUtcStamp,
  formatAlertMessage,
  FIAT_AT_CURRENT_NOTE,
} = require("../notify");

function retryAfterError(seconds) {
  const err = new Error(`Too Many Requests: retry after ${seconds}`);
  err.response = {
    statusCode: 429,
    body: {
      description: err.message,
      parameters: { retry_after: seconds },
    },
  };
  return err;
}

async function testSendRetries429ThenMarksSent() {
  const store = await openStore(":memory:");
  const slept = [];
  let attempts = 0;
  const sent = [];
  const result = await deliverAlert({
    store,
    chatId: "7",
    txHash: "0xabc",
    text: "hello",
    dryRun: false,
    sleepFn: async (ms) => {
      slept.push(ms);
    },
    send: async (chatId, text) => {
      attempts += 1;
      if (attempts === 1) {
        throw retryAfterError(0);
      }
      sent.push({ chatId, text });
    },
  });
  assert.strictEqual(result.status, "sent");
  assert.deepStrictEqual(slept, [0]);
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(await store.claimNotification("7", "0xabc"), false);

  const again = await deliverAlert({
    store,
    chatId: "7",
    txHash: "0xabc",
    text: "hello",
    dryRun: false,
    send: async () => {
      throw new Error("should not send a duplicate");
    },
  });
  assert.strictEqual(again.status, "duplicate");
  await store.close();
}

async function testFailedSendStaysUnsent() {
  const store = await openStore(":memory:");
  const err = new Error("Bad Request");
  err.response = { statusCode: 400, body: { description: "Bad Request" } };
  await assert.rejects(() =>
    deliverAlert({
      store,
      chatId: "7",
      txHash: "0xdef",
      text: "hello",
      dryRun: false,
      send: async () => {
        throw err;
      },
    })
  );
  assert.strictEqual(await store.claimNotification("7", "0xdef"), true);
  await store.close();
}

async function testRetryAfterIsHonoured() {
  const slept = [];
  let attempts = 0;
  await sendWithRetry(
    async () => {
      attempts += 1;
      if (attempts < 3) {
        throw retryAfterError(2);
      }
    },
    {
      sleep: async (ms) => {
        slept.push(ms);
      },
    }
  );
  assert.strictEqual(attempts, 3);
  assert.deepStrictEqual(slept, [2000, 2000]);
}

async function testUtcStampAndAlertShape() {
  const stamp = formatUtcStamp(1_700_000_000);
  assert.ok(stamp.date.endsWith("UTC"));
  assert.ok(stamp.time.endsWith("UTC"));
  assert.ok(stamp.date.includes("11/14/2023"));
  assert.ok(stamp.time.includes("22:13:20"));

  const transfer = {
    symbol: "FLR",
    amount: "2",
    from: "0x" + "aa".repeat(20),
    to: "0x" + "bb".repeat(20),
  };
  const prices = new Map([
    [
      transfer,
      {
        price: 0.5,
        currency: "usd",
        source: "ftso",
        sourceAttribution: "Price data by Flare FTSO",
        estimatedFromWflr: false,
      },
    ],
  ]);
  const watchAddr = transfer.to;
  const tx = { hash: "0x" + "ab".repeat(32), from: "0x" + "dd".repeat(20), to: watchAddr };
  const text = formatAlertMessage({
    activity: { summary: "Received native FLR" },
    tokenTransfers: [transfer],
    watch: { address: watchAddr, nickname: "wallet_one" },
    tx,
    receipt: { gasUsed: 21_000n, effectiveGasPrice: 1_000_000_000n },
    blockTimestamp: 1_700_000_000,
    prices,
  });
  assert.ok(text.startsWith("🚨 Flare Address Notifications\n"));
  assert.ok(text.includes("📋 Activity: Received native FLR"));
  assert.ok(text.includes("📅 Date: 11/14/2023 UTC"));
  assert.ok(text.includes("⏰ Time: 22:13:20 UTC"));
  assert.ok(text.includes("🪙 Received 2 FLR (~$1.00 USD)"));
  const tokenIdx = text.indexOf("🪙 Received");
  const txIdx = text.indexOf("🔗 Tx hash:");
  assert.ok(tokenIdx >= 0 && txIdx > tokenIdx, "token lines precede tx hash block");
  assert.ok(text.includes("ℹ️ Price data by Flare FTSO"));
  assert.ok(text.includes(FIAT_AT_CURRENT_NOTE));
  assert.ok(text.includes("📤 Send Address:"));
  assert.ok(text.includes("📥 Receive Address: wallet_one"));
  const txHash = "0x" + "ab".repeat(32);
  assert.ok(text.includes(`🔗 Tx hash: ${txHash}`));
  const feeIdx = text.indexOf("⛽ Fee paid:");
  if (feeIdx >= 0) {
    assert.ok(feeIdx < txIdx, "fee line precedes tx hash when both present");
  }
  assert.ok(text.includes("See on block explorer:"));
  assert.ok(text.includes(`https://flare-explorer.flare.network/tx/${txHash}`));
  assert.ok(!text.includes("Fee paid"), "receiver should not show gas fee");
}

async function testCounterpartyNicknameInChat() {
  const sender = "0x776e3cc00a9471bf071a8c798fdc0671c6e5ed37";
  const receiver = "0x77e45b1034b32f05f60f0df9d7182633f1f621ee";
  const transfer = {
    symbol: "WETH",
    amount: "0.01",
    from: sender,
    to: receiver,
    contract: "0x1502fa4be69d526124d453619276faccab275d3d",
  };
  const text = formatAlertMessage({
    activity: { summary: "Token transfer" },
    tokenTransfers: [transfer],
    watch: { address: receiver, nickname: "Main Trading Address" },
    chatWatches: [
      { address: sender, nickname: "OG Bifrost" },
      { address: receiver, nickname: "Main Trading Address" },
    ],
    tx: { hash: "0x" + "22".repeat(32), from: sender, to: transfer.contract },
    receipt: { gasUsed: 50_000n, effectiveGasPrice: 25n * 10n ** 9n },
    blockTimestamp: 1_700_000_000,
    prices: new Map([
      [transfer, { price: 1615, currency: "usd", source: "coingecko" }],
    ]),
    currency: "usd",
  });
  assert.ok(text.includes("OG Bifrost"));
  assert.ok(text.includes("Main Trading Address"));
  assert.ok(!text.includes("Fee paid"), "receiver alert has no fee");
}

async function testAlertShowsFeeWhenSender() {
  const from = "0x" + "ee".repeat(20);
  const to = "0x" + "ff".repeat(20);
  const transfer = {
    symbol: "FXRP",
    amount: "20",
    from,
    to,
    contract: "0xad552a648c74d49e10027ab8a618a3ad4901c5be",
  };
  const text = formatAlertMessage({
    activity: { summary: "Sent FXRP" },
    tokenTransfers: [transfer],
    watch: { address: from },
    tx: { hash: "0x" + "11".repeat(32), from, to: transfer.contract },
    receipt: { gasUsed: 100_000n, effectiveGasPrice: 25_000_000_000n },
    blockTimestamp: 1_700_000_000,
    prices: new Map(),
    flrPriceInfo: { price: 0.02, currency: "usd", source: "ftso" },
    currency: "usd",
  });
  assert.ok(text.includes("⛽ Fee paid:"));
  assert.ok(text.includes("FLR"));
  assert.ok(text.includes(FIAT_AT_CURRENT_NOTE));
}

async function main() {
  await testSendRetries429ThenMarksSent();
  await testFailedSendStaysUnsent();
  await testRetryAfterIsHonoured();
  await testUtcStampAndAlertShape();
  await testCounterpartyNicknameInChat();
  await testAlertShowsFeeWhenSender();
  console.log("notify.test.js: all assertions passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
