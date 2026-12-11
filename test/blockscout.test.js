const assert = require("assert");
const { parseV1Payload, parseV2Payload, fetchAddressInternal, resetBlockscoutForTests } = require("../blockscout");
const { alertsForBlock, legacyFromToMatch } = require("../scan");

const WATCH = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const ROUTER = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const TX = "0x" + "11".repeat(32);

function testParsers() {
  const v1 = parseV1Payload({
    status: "1",
    result: [
      {
        blockNumber: "15",
        from: ROUTER,
        to: WATCH,
        value: "1000000000000000000",
        isError: "0",
        callType: "call",
        transactionHash: TX,
        timeStamp: "1700000000",
      },
      {
        blockNumber: "15",
        from: ROUTER,
        to: WATCH,
        value: "1",
        isError: "1",
        callType: "call",
        transactionHash: TX,
      },
      {
        blockNumber: "15",
        from: ROUTER,
        to: WATCH,
        value: "5",
        isError: "0",
        callType: "staticcall",
        transactionHash: TX,
      },
    ],
  });
  assert.strictEqual(v1.length, 1);
  assert.strictEqual(v1[0].to, WATCH);
  assert.strictEqual(v1[0].value, 1000000000000000000n);

  const v2 = parseV2Payload({
    items: [
      {
        block_number: 15,
        transaction_hash: TX,
        from: { hash: ROUTER },
        to: { hash: WATCH },
        value: "1000000000000000000",
        type: "call",
        success: true,
      },
    ],
  });
  assert.strictEqual(v2.length, 1);
  assert.strictEqual(v2[0].from, ROUTER);
}

function testInternalPayoutNotVisibleOnFromTo() {
  const tx = {
    hash: TX,
    from: "0x" + "cc".repeat(20),
    to: ROUTER,
    value: 0n,
    data: "0x12345678",
  };
  assert.strictEqual(legacyFromToMatch(tx, WATCH), false);
  const [internal] = parseV2Payload({
    items: [
      {
        block_number: 15,
        transaction_hash: TX,
        from: { hash: ROUTER },
        to: { hash: WATCH },
        value: "1000000000000000000",
        type: "call",
        success: true,
      },
    ],
  });
  const alerts = alertsForBlock({
    blockNumber: 15,
    block: { timestamp: 1700000000, transactions: [tx] },
    logs: [],
    internalItems: [internal],
    watches: [{ chatId: "3", address: WATCH }],
  });
  assert.strictEqual(alerts.length, 1);
  assert.strictEqual(alerts[0].transfers[0].kind, "internal");
  assert.strictEqual(alerts[0].transfers[0].symbol, "FLR");
  assert.strictEqual(alerts[0].transfers[0].amount, "1.0");
}

async function testV2FailureFallsBackToV1() {
  resetBlockscoutForTests();
  const previous = process.env.BLOCKSCOUT_API_MODE;
  process.env.BLOCKSCOUT_API_MODE = "auto";
  const calls = [];
  const rows = await fetchAddressInternal(WATCH, 10, 20, {
    httpGet: async (url) => {
      calls.push(url);
      if (String(url).includes("/api/v2/")) {
        throw new Error("timeout");
      }
      return {
        data: {
          status: "1",
          result: [
            {
              blockNumber: "12",
              from: ROUTER,
              to: WATCH,
              value: "2",
              isError: "0",
              callType: "call",
              transactionHash: TX,
            },
          ],
        },
      };
    },
  });
  if (previous == null) {
    delete process.env.BLOCKSCOUT_API_MODE;
  } else {
    process.env.BLOCKSCOUT_API_MODE = previous;
  }
  assert.strictEqual(rows.length, 1);
  assert.ok(calls.some((url) => String(url).includes("/api/v2/")));
  assert.ok(calls.some((url) => !String(url).includes("/api/v2/")));
  resetBlockscoutForTests();
}

async function main() {
  testParsers();
  testInternalPayoutNotVisibleOnFromTo();
  await testV2FailureFallsBackToV1();
  console.log("blockscout.test.js: all assertions passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
