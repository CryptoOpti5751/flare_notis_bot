const { ethers } = require("ethers");
const log = require("./log");
const { sleep } = require("./util");

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_RETRIES = 4;

function rpcHost(url) {
  try {
    return new URL(url).host;
  } catch {
    return "unknown";
  }
}

function isRetryableRpcError(err) {
  if (!err) {
    return false;
  }
  const code = err.code;
  if (code === "CALL_EXCEPTION" || code === "BAD_DATA" || code === "INVALID_ARGUMENT") {
    return false;
  }
  if (code === "NETWORK_ERROR" || code === "TIMEOUT" || code === "SERVER_ERROR") {
    return true;
  }
  const jsonCode = err?.error?.code ?? err?.info?.error?.code;
  if (typeof jsonCode === "number" && jsonCode <= -32040 && jsonCode >= -32090) {
    return true;
  }
  const message = String(err.message || "");
  if (isIllFormedEvmRpcError(err)) {
    return true;
  }
  return /timeout|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|429|502|503|504|rate limit|too many requests|api key|not allowed to access|service unavailable/i.test(
    message
  );
}

function trimRpcUrl(value) {
  const url = String(value ?? "").trim();
  return url || null;
}

/** True when the URL clearly targets Flare P-chain, not C-chain EVM JSON-RPC. */
function looksLikePChainRpcUrl(url) {
  const path = String(url || "").toLowerCase();
  return /\/ext\/p\/?$|\/ext\/bc\/p\/?$|\/bc\/p\b/.test(path);
}

/**
 * Node returns this when eth_* is sent to the P-chain (or other non-EVM) API path.
 */
function isIllFormedEvmRpcError(err) {
  const parts = [
    err?.message,
    err?.error?.message,
    err?.info?.error?.message,
    err?.shortMessage,
  ];
  const text = parts.filter(Boolean).join(" ");
  return /request ill-formed/i.test(text) && /eth_/i.test(text);
}

/**
 * Map common misconfigurations to a working Flare C-chain EVM JSON-RPC URL.
 */
function normalizeCChainRpcUrl(url, options = {}) {
  const trimmed = trimRpcUrl(url);
  if (!trimmed) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    const path = parsed.pathname.toLowerCase();
    if (looksLikePChainRpcUrl(trimmed) && parsed.hostname.endsWith("flare.network")) {
      const fixed = `${parsed.origin}/ext/C/rpc`;
      if (options.log !== false) {
        log.warn("flare rpc url used p-chain path; switching to c-chain evm endpoint", {
          host: parsed.host,
        });
      }
      return fixed;
    }
    if (
      parsed.hostname === "flare-api.flare.network" &&
      (path === "" || path === "/")
    ) {
      return `${parsed.origin}/ext/C/rpc`;
    }
  } catch {
    return trimmed;
  }
  return trimmed;
}

function formatRpcUserError(err) {
  if (isIllFormedEvmRpcError(err)) {
    return (
      "RPC URL is not a Flare C-chain EVM endpoint (eth_blockNumber was rejected). " +
      "On Railway, set FLARE_RPC_URL to your Ankr C-chain / Standard EVM URL " +
      "(https://rpc.ankr.com/flare/<token>) or https://flare-api.flare.network/ext/C/rpc — " +
      "not the P-chain URL (/ext/P)."
    );
  }
  return String(err?.message || err);
}

function expectedChainId(env = process.env) {
  const parsed = Number(env.FLARE_CHAIN_ID ?? 14);
  return Number.isFinite(parsed) ? parsed : 14;
}

function buildProvider(url, timeoutMs) {
  const request = new ethers.FetchRequest(url);
  request.timeout = timeoutMs;
  const chainId = Number(process.env.FLARE_CHAIN_ID || 14);
  const network = ethers.Network.from(chainId);
  return new ethers.JsonRpcProvider(request, network, { staticNetwork: network });
}

function createRpcClient(options = {}) {
  const urls = (options.urls || []).filter(Boolean);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const sleepFn = options.sleep || sleep;
  const slots = urls.map((url, index) => ({
    url,
    role: index === 0 ? "primary" : "fallback",
    provider: options.providers
      ? options.providers[index]
      : buildProvider(url, timeoutMs),
  }));

  const state = {
    activeIndex: 0,
    usingFallback: false,
    lastError: null,
    lastSuccessAt: null,
    rpcFailures: 0,
    rpcFallbacks: 0,
  };

  async function rpcCall(fn, callOptions = {}) {
    if (!slots.length) {
      throw new Error("FLARE_RPC_URL is not set");
    }
    const retries = callOptions.retries ?? options.retries ?? DEFAULT_RETRIES;
    let delay = options.backoffMs ?? 400;
    let lastErr;
    for (let attempt = 0; attempt < retries; attempt += 1) {
      const slot = slots[state.activeIndex];
      try {
        const result = await fn(slot.provider);
        state.lastSuccessAt = Date.now();
        state.lastError = null;
        return result;
      } catch (err) {
        lastErr = err;
        state.lastError = err.message || String(err);
        state.rpcFailures += 1;
        log.warn("rpc call failed", {
          attempt: attempt + 1,
          host: rpcHost(slot.url),
          code: err.code || null,
          error: err.message,
        });
        if (!isRetryableRpcError(err)) {
          throw err;
        }
        if (slots.length > 1) {
          state.activeIndex = (state.activeIndex + 1) % slots.length;
          state.usingFallback = slots[state.activeIndex].role === "fallback";
          state.rpcFallbacks += 1;
          log.warn("switching rpc", {
            host: rpcHost(slots[state.activeIndex].url),
            role: slots[state.activeIndex].role,
          });
        }
        if (attempt < retries - 1) {
          await sleepFn(delay);
          delay = Math.min(delay * 2, 8000);
        }
      }
    }
    throw lastErr;
  }

  function getProvider() {
    if (!slots.length) {
      throw new Error("FLARE_RPC_URL is not set");
    }
    return slots[state.activeIndex].provider;
  }

  function getRpcStatus() {
    const slot = slots[state.activeIndex];
    return {
      host: slot ? rpcHost(slot.url) : null,
      role: slot ? slot.role : null,
      usingFallback: state.usingFallback,
      lastError: state.lastError,
      lastSuccessAt: state.lastSuccessAt,
      rpcFailures: state.rpcFailures,
      rpcFallbacks: state.rpcFallbacks,
      fallbackConfigured: slots.length > 1,
    };
  }

  return { rpcCall, getProvider, getRpcStatus, slots };
}

let client = null;

function urlsFromEnv(env = process.env) {
  return [
    normalizeCChainRpcUrl(env.FLARE_RPC_URL, { log: true }),
    normalizeCChainRpcUrl(env.FLARE_RPC_FALLBACK_URL, { log: false }),
  ].filter(Boolean);
}

/**
 * Fail fast when FLARE_RPC_URL is wrong (P-chain URL, bad key, wrong network).
 */
async function verifyCChainRpcAtStartup(options = {}) {
  const env = options.env || process.env;
  const primary = trimRpcUrl(env.FLARE_RPC_URL);
  if (!primary) {
    throw new Error("FLARE_RPC_URL is not set");
  }
  const normalized = normalizeCChainRpcUrl(primary);
  if (looksLikePChainRpcUrl(normalized || primary)) {
    throw new Error(
      "FLARE_RPC_URL looks like a P-chain endpoint; use Flare C-chain EVM JSON-RPC (eth_*), for example Ankr Standard EVM / C-chain HTTPS URL"
    );
  }
  const call = options.rpcCall || rpcCall;
  const chainId = expectedChainId(env);
  const head = await call((provider) => provider.getBlockNumber());
  if (!Number.isFinite(Number(head))) {
    throw new Error("RPC did not return a valid block number; check FLARE_RPC_URL is C-chain EVM JSON-RPC");
  }
  const chainIdHex = await call((provider) => provider.send("eth_chainId", []));
  const actual = Number.parseInt(String(chainIdHex), 16);
  if (actual !== chainId) {
    throw new Error(
      `RPC chain id ${actual} does not match FLARE_CHAIN_ID ${chainId}; check FLARE_RPC_URL is Flare mainnet C-chain`
    );
  }
  const status =
    typeof options.getRpcStatus === "function" ? options.getRpcStatus() : getRpcStatus();
  log.info("flare c-chain rpc ok", {
    host: status.host,
    role: status.role,
    chainId: actual,
    fallbackConfigured: Boolean(trimRpcUrl(env.FLARE_RPC_FALLBACK_URL)),
  });
}

function getClient() {
  if (!client) {
    client = createRpcClient({
      urls: urlsFromEnv(),
      timeoutMs: Number(process.env.RPC_TIMEOUT_MS || DEFAULT_TIMEOUT_MS),
      retries: Number(process.env.RPC_MAX_RETRIES || DEFAULT_RETRIES),
      backoffMs: Number(process.env.RPC_BACKOFF_MS || 400),
    });
  }
  return client;
}

function getProvider() {
  return getClient().getProvider();
}

function rpcCall(fn, options) {
  return getClient().rpcCall(fn, options);
}

function getRpcStatus() {
  if (!process.env.FLARE_RPC_URL) {
    return {
      host: null,
      role: null,
      usingFallback: false,
      lastError: "FLARE_RPC_URL is not set",
      lastSuccessAt: null,
      rpcFailures: 0,
      rpcFallbacks: 0,
      fallbackConfigured: Boolean(process.env.FLARE_RPC_FALLBACK_URL),
    };
  }
  return getClient().getRpcStatus();
}

function resetChainForTests() {
  client = null;
}

module.exports = {
  rpcHost,
  isRetryableRpcError,
  isIllFormedEvmRpcError,
  looksLikePChainRpcUrl,
  normalizeCChainRpcUrl,
  formatRpcUserError,
  trimRpcUrl,
  expectedChainId,
  createRpcClient,
  getProvider,
  rpcCall,
  getRpcStatus,
  verifyCChainRpcAtStartup,
  resetChainForTests,
};
