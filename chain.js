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
  const message = String(err.message || "");
  return /timeout|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|429|502|503|504/i.test(
    message
  );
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

function urlsFromEnv() {
  return [process.env.FLARE_RPC_URL, process.env.FLARE_RPC_FALLBACK_URL].filter(Boolean);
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
  createRpcClient,
  getProvider,
  rpcCall,
  getRpcStatus,
  resetChainForTests,
};
