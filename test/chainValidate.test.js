const assert = require("assert");
const {
  isRetryableRpcError,
  isIllFormedEvmRpcError,
  looksLikePChainRpcUrl,
  normalizeCChainRpcUrl,
  trimRpcUrl,
  verifyCChainRpcAtStartup,
  resetChainForTests,
} = require("../chain");

function testPChainUrlDetection() {
  assert.strictEqual(
    looksLikePChainRpcUrl("https://flare-api.flare.network/ext/P"),
    true
  );
  assert.strictEqual(
    looksLikePChainRpcUrl("https://rpc.ankr.com/flare/abc123"),
    false
  );
  assert.strictEqual(
    looksLikePChainRpcUrl("https://flare-api.flare.network/ext/C/rpc"),
    false
  );
}

function testTrimRpcUrl() {
  assert.strictEqual(trimRpcUrl("  https://x/rpc  "), "https://x/rpc");
  assert.strictEqual(trimRpcUrl(""), null);
}

function testProviderAuthErrorsAreRetryable() {
  const err = new Error("could not coalesce error");
  err.error = { code: -32052, message: "API key is not allowed to access blockchain" };
  assert.strictEqual(isRetryableRpcError(err), true);
}

async function testVerifyRejectsPChainUrl() {
  const prev = process.env.FLARE_RPC_URL;
  process.env.FLARE_RPC_URL = "https://rpc.ankr.com/ext/P";
  try {
    await assert.rejects(
      () => verifyCChainRpcAtStartup(),
      /P-chain endpoint/
    );
  } finally {
    if (prev === undefined) {
      delete process.env.FLARE_RPC_URL;
    } else {
      process.env.FLARE_RPC_URL = prev;
    }
    resetChainForTests();
  }
}

function testNormalizeFlarePtoC() {
  assert.strictEqual(
    normalizeCChainRpcUrl("https://flare-api.flare.network/ext/P", { log: false }),
    "https://flare-api.flare.network/ext/C/rpc"
  );
  assert.strictEqual(
    normalizeCChainRpcUrl("https://rpc.ankr.com/flare/abc", { log: false }),
    "https://rpc.ankr.com/flare/abc"
  );
}

function testIllFormedErrorDetection() {
  const err = new Error('rpc: service/method request ill-formed: "eth_blockNumber"');
  assert.strictEqual(isIllFormedEvmRpcError(err), true);
  assert.strictEqual(isRetryableRpcError(err), true);
}

async function testVerifyChainId() {
  await verifyCChainRpcAtStartup({
    env: { FLARE_RPC_URL: "https://primary.example", FLARE_CHAIN_ID: "14" },
    rpcCall: async (fn) =>
      fn({
        async getBlockNumber() {
          return 123;
        },
        async send(method) {
          if (method === "eth_chainId") {
            return "0xe";
          }
          throw new Error(`unexpected ${method}`);
        },
      }),
    getRpcStatus: () => ({ host: "primary.example", role: "primary" }),
  });
}

async function main() {
  testPChainUrlDetection();
  testTrimRpcUrl();
  testNormalizeFlarePtoC();
  testIllFormedErrorDetection();
  testProviderAuthErrorsAreRetryable();
  await testVerifyRejectsPChainUrl();
  await testVerifyChainId();
  console.log("chainValidate.test.js: all assertions passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});