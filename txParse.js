const { ethers } = require("ethers");

const ERC20_ABI = [
  "event Transfer(address indexed from, address indexed to, uint256 value)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
];

const erc20Iface = new ethers.Interface(ERC20_ABI);
const tokenMetaCache = new Map();

async function getTokenMeta(contractAddress, provider) {
  const key = contractAddress.toLowerCase();
  if (tokenMetaCache.has(key)) {
    return tokenMetaCache.get(key);
  }

  const tokenContract = new ethers.Contract(contractAddress, ERC20_ABI, provider);
  const [symbol, decimals] = await Promise.all([
    tokenContract.symbol(),
    tokenContract.decimals(),
  ]);

  const meta = { symbol, decimals };
  tokenMetaCache.set(key, meta);
  return meta;
}

function clearTokenMetaCache() {
  tokenMetaCache.clear();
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

  for (const log of receipt.logs) {
    try {
      const parsed = erc20Iface.parseLog(log);
      if (parsed.name !== "Transfer") continue;

      const from = parsed.args.from.toLowerCase();
      const to = parsed.args.to.toLowerCase();

      if (from !== watch && to !== watch) continue;

      const { symbol, decimals } = await getTokenMeta(log.address, provider);
      const amount = ethers.formatUnits(parsed.args.value, decimals);

      tokenTransfers.push({
        symbol,
        amount,
        from,
        to,
        contract: log.address.toLowerCase(),
      });
    } catch {
      /* not a standard ERC-20 Transfer log */
    }
  }

  if (tx.value && tx.value > 0n) {
    tokenTransfers.push({
      symbol: "FLR",
      amount: ethers.formatEther(tx.value),
      from: tx.from.toLowerCase(),
      to: tx.to?.toLowerCase(),
    });
  }

  return tokenTransfers;
}

module.exports = {
  ERC20_ABI,
  erc20Iface,
  collectTokenTransfers,
  getTokenMeta,
  clearTokenMetaCache,
};
