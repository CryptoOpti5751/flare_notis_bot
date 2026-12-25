const assert = require("assert");
const { createRpcClient } = require("../chain");

async function testFallbackAfterTimeout() {
  const slept = [];
  const calls = [];
  const primary = {
    async getBlockNumber() {
      calls.push("primary");
      const err = new Error("request timeout");
      err.code = "TIMEOUT";
      throw err;
    },
  };
  const fallback = {
    async getBlockNumber() {
      calls.push("fallback");
      return 5;
    },
  };
  const client = createRpcClient({
    urls: ["https://primary.example/rpc/secret", "https://fallback.example/rpc"],
    providers: [primary, fallback],
    retries: 3,
    backoffMs: 25,
    sleep: async (ms) => {
      slept.push(ms);
    },
  });
  const head = await client.rpcCall((provider) => provider.getBlockNumber());
  assert.strictEqual(head, 5);
  assert.deepStrictEqual(calls, ["primary", "fallback"]);
  assert.deepStrictEqual(slept, [25]);
  const status = client.getRpcStatus();
  assert.strictEqual(status.role, "fallback");
  assert.strictEqual(status.usingFallback, true);
  assert.strictEqual(status.host, "fallback.example");
  assert.ok(!JSON.stringify(status).includes("secret"));
}

async function testFallbackAfterIllFormedEvm() {
  const calls = [];
  const ill = new Error("could not coalesce error");
  ill.error = {
    code: -32000,
    message: 'rpc: service/method request ill-formed: "eth_blockNumber"',
  };
  const primary = {
    async getBlockNumber() {
      calls.push("primary");
      throw ill;
    },
  };
  const fallback = {
    async getBlockNumber() {
      calls.push("fallback");
      return 99;
    },
  };
  const client = createRpcClient({
    urls: ["https://primary.example/rpc", "https://fallback.example/rpc"],
    providers: [primary, fallback],
    retries: 3,
    backoffMs: 10,
    sleep: async () => {},
  });
  const head = await client.rpcCall((provider) => provider.getBlockNumber());
  assert.strictEqual(head, 99);
  assert.deepStrictEqual(calls, ["primary", "fallback"]);
}

async function testCallExceptionIsNotRetried() {
  let calls = 0;
  const client = createRpcClient({
    urls: ["https://primary.example/rpc", "https://fallback.example/rpc"],
    providers: [
      {
        async getBlock() {
          calls += 1;
          const err = new Error("revert");
          err.code = "CALL_EXCEPTION";
          throw err;
        },
      },
      {
        async getBlock() {
          calls += 1;
          return { number: 1 };
        },
      },
    ],
    retries: 4,
    sleep: async () => {},
  });
  await assert.rejects(() => client.rpcCall((provider) => provider.getBlock(1)));
  assert.strictEqual(calls, 1);
}

async function main() {
  await testFallbackAfterTimeout();
  await testFallbackAfterIllFormedEvm();
  await testCallExceptionIsNotRetried();
  console.log("chainRetry.test.js: all assertions passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
