const { ethers } = require("ethers");
const log = require("./log");
const { RNAT_ADDRESS } = require("./price");

const ERC20_ABI = [
  "event Transfer(address indexed from, address indexed to, uint256 value)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
];

const erc20Iface = new ethers.Interface(ERC20_ABI);
const tokenMetaCache = new Map();
const tokenMetaFailures = new Map();

/** On-chain metadata can fail for RNat; alerts should still show rFLR. */
function knownTokenMeta(contractAddress) {
  const key = contractAddress?.toLowerCase();
  if (key === RNAT_ADDRESS) {
    return { symbol: "rFLR", decimals: 18 };
  }
  return null;
}

function isProviderFailure(err) {
  const code = err?.code;
  if (code === "NETWORK_ERROR" || code === "TIMEOUT" || code === "SERVER_ERROR") {
    return true;
  }
  if (code === "CALL_EXCEPTION" || code === "BAD_DATA" || code === "INVALID_ARGUMENT") {
    return false;
  }
  return /timeout|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|502|503|504/i.test(
    String(err?.message || "")
  );
}

async function getTokenMeta(contractAddress, provider) {
  const key = contractAddress.toLowerCase();
  const known = knownTokenMeta(key);
  if (known) {
    return known;
  }
  if (tokenMetaCache.has(key)) {
    return tokenMetaCache.get(key);
  }

  const tokenContract = new ethers.Contract(contractAddress, ERC20_ABI, provider);
  try {
    const [symbol, decimals] = await Promise.all([
      tokenContract.symbol(),
      tokenContract.decimals(),
    ]);
    const meta = { symbol, decimals: Number(decimals) };
    tokenMetaCache.set(key, meta);
    tokenMetaFailures.delete(key);
    return meta;
  } catch (err) {
    if (isProviderFailure(err)) {
      const attempts = (tokenMetaFailures.get(key) || 0) + 1;
      tokenMetaFailures.set(key, attempts);
      if (attempts < 3) {
        throw err;
      }
      log.warn("token metadata failed repeatedly; using fallback", {
        contract: key,
        error: err.message,
      });
    }
    const fallback = knownTokenMeta(key) || { symbol: "UNKNOWN", decimals: 18 };
    tokenMetaCache.set(key, fallback);
    return fallback;
  }
}

function clearTokenMetaCache() {
  tokenMetaCache.clear();
  tokenMetaFailures.clear();
}

/**
 * @param {import('ethers').Provider} provider
 * @param {import('ethers').TransactionResponse} tx
 * @param {import('ethers').TransactionReceipt} receipt
 * @param {string} watchAddress lowercased
 */
async function collectTokenTransfers(provider, tx, receipt, watchAddress) {
  const watch = watchAddress.toLowerCase();
  const tokenTransfers = [];

  for (const entry of receipt.logs) {
    let parsed;
    try {
      parsed = erc20Iface.parseLog(entry);
    } catch {
      continue;
    }
    if (!parsed || parsed.name !== "Transfer") {
      continue;
    }

    const from = parsed.args.from.toLowerCase();
    const to = parsed.args.to.toLowerCase();
    if (from !== watch && to !== watch) {
      continue;
    }

    const { symbol, decimals } = await getTokenMeta(entry.address, provider);
    const amount = ethers.formatUnits(parsed.args.value, decimals);
    tokenTransfers.push({
      symbol,
      amount,
      from,
      to,
      contract: entry.address.toLowerCase(),
    });
  }

  if (tx.value && tx.value > 0n) {
    const from = tx.from?.toLowerCase();
    const to = tx.to?.toLowerCase() || null;
    if (from === watch || to === watch) {
      tokenTransfers.push({
        symbol: "FLR",
        amount: ethers.formatEther(tx.value),
        from,
        to,
      });
    }
  }

  return tokenTransfers;
}

module.exports = {
  ERC20_ABI,
  erc20Iface,
  collectTokenTransfers,
  getTokenMeta,
  clearTokenMetaCache,
  isProviderFailure,
};
