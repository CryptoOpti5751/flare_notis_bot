/** Dedupe key for one merged alert per chat+tx (not per wallet). */
const MERGED_ALERT_DEDUPE_KEY = "__internal_merge__";

const INTERNAL_TRANSFER_SUMMARY = "Transfer between your wallets";

function normalize(addr) {
  return addr ? String(addr).toLowerCase() : "";
}

function watchesForChat(allWatches, chatId) {
  return (allWatches || []).filter(
    (w) => String(w.chatId) === String(chatId)
  );
}

function erc20Transfers(alert) {
  return (alert.transfers || []).filter((t) => t.kind === "erc20");
}

/**
 * True when every alert in the group is a watched wallet on both ends of the same ERC-20 transfer(s).
 */
function isPureInternalGroup(group, chatWatchAddrs) {
  if (group.length < 2) {
    return false;
  }

  const watchSet = new Set(chatWatchAddrs.map(normalize));
  let from;
  let to;

  for (const alert of group) {
    const erc20 = erc20Transfers(alert);
    if (!erc20.length) {
      return false;
    }
    for (const t of erc20) {
      const f = normalize(t.from);
      const recipient = normalize(t.to);
      if (!watchSet.has(f) || !watchSet.has(recipient) || f === recipient) {
        return false;
      }
      if (from == null) {
        from = f;
        to = recipient;
      } else if (f !== from || recipient !== to) {
        return false;
      }
    }
    const addr = normalize(alert.watch.address);
    if (addr !== from && addr !== to) {
      return false;
    }
  }

  const addrsInGroup = new Set(group.map((a) => normalize(a.watch.address)));
  return addrsInGroup.has(from) && addrsInGroup.has(to);
}

function mergeInternalGroup(group) {
  const txFrom = normalize(group[0].tx?.from);
  const primary =
    group.find((a) => normalize(a.watch.address) === txFrom)?.watch ||
    group[0].watch;
  return {
    ...group[0],
    watch: primary,
    internalMerge: true,
  };
}

/**
 * Collapse duplicate alerts for the same chat+tx when both sides are watched in that chat.
 * @returns {object[]}
 */
function collapseInternalTransferAlerts(alerts, allWatches) {
  const byKey = new Map();
  for (const alert of alerts) {
    const key = `${alert.watch.chatId}:${alert.txHash}`;
    if (!byKey.has(key)) {
      byKey.set(key, []);
    }
    byKey.get(key).push(alert);
  }

  const collapsed = [];
  for (const group of byKey.values()) {
    if (group.length === 1) {
      collapsed.push(group[0]);
      continue;
    }
    const chatId = group[0].watch.chatId;
    const chatWatchAddrs = watchesForChat(allWatches, chatId).map((w) =>
      w.address.toLowerCase()
    );
    if (isPureInternalGroup(group, chatWatchAddrs)) {
      collapsed.push(mergeInternalGroup(group));
    } else {
      collapsed.push(...group);
    }
  }
  return collapsed;
}

module.exports = {
  MERGED_ALERT_DEDUPE_KEY,
  INTERNAL_TRANSFER_SUMMARY,
  collapseInternalTransferAlerts,
  isPureInternalGroup,
};