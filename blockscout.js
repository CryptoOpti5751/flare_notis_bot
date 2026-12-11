const axios = require("axios");
const log = require("./log");

const DEFAULT_V2_BASE = "https://flare-explorer.flare.network/api/v2";
const DEFAULT_V1_BASE = "https://flare-explorer.flare.network/api";

let v2Disabled = false;

function httpTimeout() {
  return Number(process.env.BLOCKSCOUT_TIMEOUT_MS || process.env.HTTP_TIMEOUT_MS || 8000);
}

function normalizeInternal(row) {
  if (!row) {
    return null;
  }
  const callType = String(row.callType || row.type || "call").toLowerCase();
  if (callType === "delegatecall" || callType === "staticcall") {
    return null;
  }
  let value = 0n;
  try {
    value = BigInt(row.value || 0);
  } catch {
    return null;
  }
  if (value <= 0n) {
    return null;
  }
  const success =
    row.success === true ||
    row.success === "true" ||
    String(row.isError ?? "0") === "0";
  if (!success) {
    return null;
  }
  const from = (row.from?.hash || row.from || "").toString().toLowerCase();
  const to = (row.to?.hash || row.to || "").toString().toLowerCase();
  const txHash = (row.transactionHash || row.transaction_hash || row.hash || "")
    .toString()
    .toLowerCase();
  const blockNumber = Number(row.blockNumber ?? row.block_number);
  if (!from || !txHash || !Number.isFinite(blockNumber)) {
    return null;
  }
  return {
    blockNumber,
    txHash,
    from,
    to: to || null,
    value,
    success: true,
    callType,
    timestamp: Number(row.timeStamp ?? row.timestamp ?? 0) || null,
  };
}

function parseV1Payload(payload) {
  const rows = Array.isArray(payload?.result) ? payload.result : [];
  return rows.map(normalizeInternal).filter(Boolean);
}

function parseV2Payload(payload) {
  const rows = Array.isArray(payload?.items) ? payload.items : [];
  return rows.map(normalizeInternal).filter(Boolean);
}

async function defaultHttpGet(url, config) {
  return axios.get(url, {
    timeout: httpTimeout(),
    ...config,
    headers: {
      accept: "application/json",
      ...(config?.headers || {}),
    },
  });
}

async function fetchV1(address, fromBlock, toBlock, httpGet) {
  const base = process.env.BLOCKSCOUT_V1_API || DEFAULT_V1_BASE;
  const items = [];
  const pageSize = 100;
  for (let page = 1; page <= 5; page += 1) {
    const response = await httpGet(base, {
      params: {
        module: "account",
        action: "txlistinternal",
        address,
        startblock: fromBlock,
        endblock: toBlock,
        page,
        offset: pageSize,
        sort: "asc",
      },
    });
    const batch = parseV1Payload(response.data);
    items.push(...batch);
    if (batch.length < pageSize) {
      break;
    }
  }
  return items.filter(
    (item) => item.blockNumber >= fromBlock && item.blockNumber <= toBlock
  );
}

async function fetchV2(address, fromBlock, toBlock, httpGet) {
  const base = (process.env.BLOCKSCOUT_API_BASE || DEFAULT_V2_BASE).replace(/\/$/, "");
  const items = [];
  let next = null;
  for (let page = 0; page < 5; page += 1) {
    const response = await httpGet(
      `${base}/addresses/${address}/internal-transactions`,
      { params: next || undefined }
    );
    const payload = response.data || {};
    const batch = parseV2Payload(payload);
    let reachedOlder = false;
    for (const item of batch) {
      if (item.blockNumber < fromBlock) {
        reachedOlder = true;
        continue;
      }
      if (item.blockNumber <= toBlock) {
        items.push(item);
      }
    }
    if (reachedOlder || !payload.next_page_params) {
      break;
    }
    next = payload.next_page_params;
  }
  return items;
}

async function fetchAddressInternal(address, fromBlock, toBlock, deps = {}) {
  const httpGet = deps.httpGet || defaultHttpGet;
  const mode = String(process.env.BLOCKSCOUT_API_MODE || "auto").toLowerCase();
  if (mode !== "v1" && !v2Disabled) {
    try {
      return await fetchV2(address, fromBlock, toBlock, httpGet);
    } catch (err) {
      if (mode === "v2") {
        throw err;
      }
      v2Disabled = true;
      log.warn("blockscout v2 internal-transactions failed; using txlistinternal", {
        error: err.message,
      });
    }
  }
  return fetchV1(address, fromBlock, toBlock, httpGet);
}

async function fetchInternalTransfers(addresses, fromBlock, toBlock, deps = {}) {
  if (String(process.env.BLOCKSCOUT_DISABLED || "") === "1") {
    return [];
  }
  const items = [];
  for (const address of addresses) {
    try {
      const rows = await fetchAddressInternal(address, fromBlock, toBlock, deps);
      items.push(...rows);
    } catch (err) {
      log.warn("blockscout internal transaction fetch failed", {
        address,
        error: err.message,
      });
    }
  }
  return items;
}

function resetBlockscoutForTests() {
  v2Disabled = false;
}

module.exports = {
  DEFAULT_V2_BASE,
  DEFAULT_V1_BASE,
  normalizeInternal,
  parseV1Payload,
  parseV2Payload,
  fetchAddressInternal,
  fetchInternalTransfers,
  resetBlockscoutForTests,
};
