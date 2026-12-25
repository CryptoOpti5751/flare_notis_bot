const { ethers } = require("ethers");
const { erc20Iface } = require("./txParse");
const { watchInitiatedRewardClaim } = require("./flareSystemRewards");

const TRANSFER_TOPIC = ethers.id("Transfer(address,address,uint256)");

function padAddress(address) {
  return ethers.zeroPadValue(address, 32).toLowerCase();
}

function uniqueAddresses(addresses) {
  const out = [];
  const seen = new Set();
  for (const address of addresses || []) {
    if (!address || !ethers.isAddress(address)) {
      continue;
    }
    const key = address.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(key);
  }
  return out;
}

function chunk(items, size) {
  const out = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

async function fetchTransferLogs(provider, addresses, fromBlock, toBlock) {
  const padded = uniqueAddresses(addresses).map(padAddress);
  if (!padded.length || fromBlock > toBlock) {
    return [];
  }
  const logs = [];
  for (const group of chunk(padded, 40)) {
    const [sent, received] = await Promise.all([
      provider.getLogs({
        fromBlock,
        toBlock,
        topics: [TRANSFER_TOPIC, group],
      }),
      provider.getLogs({
        fromBlock,
        toBlock,
        topics: [TRANSFER_TOPIC, null, group],
      }),
    ]);
    logs.push(...sent, ...received);
  }

  const seen = new Set();
  const deduped = [];
  for (const entry of logs) {
    const index = entry.index ?? entry.logIndex ?? 0;
    const key = `${String(entry.transactionHash).toLowerCase()}:${index}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    deduped.push(entry);
  }
  return deduped;
}

function parseTransferLog(log) {
  if (!log?.topics || log.topics.length !== 3) {
    return null;
  }
  if (String(log.topics[0]).toLowerCase() !== TRANSFER_TOPIC) {
    return null;
  }
  try {
    const parsed = erc20Iface.parseLog({ topics: log.topics, data: log.data });
    if (!parsed || parsed.name !== "Transfer") {
      return null;
    }
    return {
      from: String(parsed.args.from).toLowerCase(),
      to: String(parsed.args.to).toLowerCase(),
      value: parsed.args.value,
      contract: String(log.address).toLowerCase(),
      txHash: String(log.transactionHash).toLowerCase(),
      blockNumber: Number(log.blockNumber),
      logIndex: Number(log.index ?? log.logIndex ?? 0),
    };
  } catch {
    return null;
  }
}

/**
 * Flare JSON-RPC returns full txs from eth_getBlockByNumber(_, true), but ethers v6
 * getBlock still leaves transactions as hashes. Hydrate before native-FLR detection.
 */
async function hydrateBlockTransactions(block, rpcCall) {
  if (!block?.transactions?.length) {
    return block;
  }
  if (typeof block.transactions[0] !== "string") {
    return block;
  }
  const transactions = [];
  for (const hash of block.transactions) {
    const txHash = String(hash).toLowerCase();
    const tx = await rpcCall((provider) => provider.getTransaction(txHash));
    if (!tx) {
      continue;
    }
    transactions.push({
      hash: String(tx.hash).toLowerCase(),
      from: tx.from ? String(tx.from).toLowerCase() : null,
      to: tx.to ? String(tx.to).toLowerCase() : null,
      value: typeof tx.value === "bigint" ? tx.value : BigInt(tx.value || 0),
      data: tx.data || "0x",
    });
  }
  return { ...block, transactions };
}

function normalizeBlockTx(item) {
  if (!item || typeof item === "string") {
    return null;
  }
  let value = 0n;
  if (typeof item.value === "bigint") {
    value = item.value;
  } else if (item.value != null && item.value !== "") {
    value = BigInt(item.value);
  }
  return {
    hash: String(item.hash).toLowerCase(),
    from: item.from ? String(item.from).toLowerCase() : null,
    to: item.to ? String(item.to).toLowerCase() : null,
    value,
    data: item.data || "0x",
  };
}

function legacyFromToMatch(tx, watchAddress) {
  const watch = watchAddress.toLowerCase();
  return tx?.from?.toLowerCase() === watch || tx?.to?.toLowerCase() === watch;
}

/**
 * Watches that should be notified for this block, in watch-list order.
 * Includes ERC-20 logs where the watched address is not tx.from/tx.to,
 * direct native value, and internal native transfers.
 */
function alertsForBlock({ blockNumber, block, logs, internalItems, watches }) {
  const parsedLogs = [];
  for (const raw of logs || []) {
    const parsed = raw && raw.contract && raw.txHash ? raw : parseTransferLog(raw);
    if (!parsed) {
      continue;
    }
    if (parsed.blockNumber && parsed.blockNumber !== blockNumber) {
      continue;
    }
    parsedLogs.push(parsed);
  }

  const blockTxs = new Map();
  for (const item of block?.transactions || []) {
    const tx = normalizeBlockTx(item);
    if (tx) {
      blockTxs.set(tx.hash, tx);
    }
  }

  const txByHash = new Map();
  function ensure(hash) {
    const key = String(hash).toLowerCase();
    if (!txByHash.has(key)) {
      txByHash.set(key, {
        hash: key,
        tx: blockTxs.get(key) || null,
        events: [],
        natives: [],
      });
    }
    return txByHash.get(key);
  }

  for (const event of parsedLogs) {
    ensure(event.txHash).events.push(event);
  }

  for (const tx of blockTxs.values()) {
    const watched = (watches || []).some((watch) =>
      legacyFromToMatch(tx, watch.address)
    );
    if (watched) {
      ensure(tx.hash);
    }
  }

  for (const item of internalItems || []) {
    if (Number(item.blockNumber) !== blockNumber) {
      continue;
    }
    if (!item.success || !item.value || item.value <= 0n) {
      continue;
    }
    if (item.callType === "delegatecall" || item.callType === "staticcall") {
      continue;
    }
    const from = item.from?.toLowerCase();
    const to = item.to?.toLowerCase() || null;
    const watched = (watches || []).some((watch) => {
      const addr = watch.address.toLowerCase();
      return addr === from || addr === to;
    });
    if (!watched || !item.txHash) {
      continue;
    }
    const entry = ensure(item.txHash);
    const outer = entry.tx;
    if (
      outer &&
      outer.from === from &&
      outer.to === to &&
      outer.value === item.value
    ) {
      continue;
    }
    const duplicate = entry.natives.some(
      (native) =>
        native.from === from && native.to === to && native.valueWei === item.value
    );
    if (duplicate) {
      continue;
    }
    entry.natives.push({
      symbol: "FLR",
      amount: ethers.formatEther(item.value),
      from,
      to,
      valueWei: item.value,
      kind: "internal",
    });
  }

  const alerts = [];
  for (const watch of watches || []) {
    const addr = watch.address.toLowerCase();
    for (const entry of txByHash.values()) {
      const transfers = [];
      for (const event of entry.events) {
        if (event.from === addr || event.to === addr) {
          transfers.push({
            kind: "erc20",
            from: event.from,
            to: event.to,
            value: event.value,
            contract: event.contract,
            symbol: event.symbol || null,
            amount: event.amount || null,
          });
        }
      }
      if (
        entry.tx &&
        entry.tx.value > 0n &&
        (entry.tx.from === addr || entry.tx.to === addr)
      ) {
        transfers.push({
          kind: "native",
          symbol: "FLR",
          amount: ethers.formatEther(entry.tx.value),
          from: entry.tx.from,
          to: entry.tx.to,
          valueWei: entry.tx.value,
        });
      }
      for (const native of entry.natives) {
        if (native.from === addr || native.to === addr) {
          transfers.push(native);
        }
      }
      const rewardClaimWithoutTransfer =
        entry.tx && watchInitiatedRewardClaim(entry.tx, addr);
      if (!transfers.length && !rewardClaimWithoutTransfer) {
        continue;
      }
      alerts.push({
        watch,
        txHash: entry.hash,
        tx: entry.tx,
        transfers,
        blockNumber,
        timestamp: block?.timestamp ?? null,
      });
    }
  }
  return alerts;
}

module.exports = {
  TRANSFER_TOPIC,
  padAddress,
  uniqueAddresses,
  fetchTransferLogs,
  parseTransferLog,
  normalizeBlockTx,
  legacyFromToMatch,
  hydrateBlockTransactions,
  alertsForBlock,
};
