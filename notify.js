const log = require("./log");
const { sleep, isDryRun } = require("./util");
const { RFLR_PRICE_NOTE, priceSourceAttribution } = require("./price");
const { DEFAULT_CURRENCY, formatFiatEstimate, normalizeCurrency } = require("./currency");
const { formatTxExplorerLines, formatTxFeeLine } = require("./txDisplay");
const { DISPLAY_NAME } = require("./projectMeta");

/** Shown when fiat estimates appear on alerts or debug output. */
const FIAT_AT_CURRENT_NOTE =
  "Fiat amounts use current prices, not the price at transaction time.";

function formatUtcStamp(unixSeconds) {
  const date = new Date(Number(unixSeconds) * 1000);
  const day = date.toLocaleDateString("en-US", { timeZone: "UTC" });
  const time = date.toLocaleTimeString("en-US", {
    timeZone: "UTC",
    hour12: false,
  });
  return {
    date: `${day} UTC`,
    time: `${time} UTC`,
  };
}

function telegramRetryAfterSeconds(err) {
  const body = err?.response?.body || err?.response?.data;
  const direct = body?.parameters?.retry_after;
  if (direct != null && Number.isFinite(Number(direct))) {
    return Number(direct);
  }
  const description = body?.description || err?.message || "";
  const match = String(description).match(/retry after (\d+)/i);
  return match ? Number(match[1]) : null;
}

function isFatalTelegramChatError(err) {
  const description = String(
    err?.response?.body?.description || err?.response?.data?.description || err?.message || ""
  );
  return /chat not found|bot was blocked by the user|user is deactivated|PEER_ID_INVALID|group chat was upgraded to a supergroup/i.test(
    description
  );
}

function isRetryableSendError(err) {
  if (telegramRetryAfterSeconds(err) != null) {
    return true;
  }
  const status = Number(err?.response?.statusCode || err?.response?.status || 0);
  if (status === 429 || status >= 500) {
    return true;
  }
  return /ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up|network/i.test(
    String(err?.message || "")
  );
}

function nicknameByAddress(chatWatches) {
  const map = new Map();
  for (const entry of chatWatches || []) {
    const addr = entry.address?.toLowerCase();
    if (addr) {
      map.set(addr, entry);
    }
  }
  return map;
}

function formatAddressLabel(address, watch, byAddress) {
  const lower = String(address).toLowerCase();
  if (watch?.nickname && lower === watch.address?.toLowerCase()) {
    return `${watch.nickname} (${watch.address})`;
  }
  const meta = byAddress.get(lower);
  if (meta?.nickname) {
    return `${meta.nickname} (${meta.address})`;
  }
  return address;
}

async function sendWithRetry(send, options = {}) {
  const maxAttempts = options.maxAttempts ?? 4;
  const sleepFn = options.sleep || sleep;
  let delay = options.initialDelayMs ?? 1000;
  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await send();
    } catch (err) {
      lastErr = err;
      const retryAfter = telegramRetryAfterSeconds(err);
      const retryable = retryAfter != null || isRetryableSendError(err);
      if (!retryable || attempt === maxAttempts) {
        throw err;
      }
      const wait = retryAfter != null ? retryAfter * 1000 : delay;
      log.warn("telegram send retry", {
        attempt,
        waitMs: wait,
        error: err.message,
      });
      await sleepFn(wait);
      delay = Math.min(delay * 2, 30_000);
    }
  }
  throw lastErr;
}

function formatAlertMessage({
  activity,
  tokenTransfers,
  watch,
  tx,
  receipt,
  blockTimestamp,
  prices,
  flrPriceInfo,
  currency = DEFAULT_CURRENCY,
  chatWatches = [],
  internalWalletTransfer = false,
  titleLine = null,
}) {
  const displayCurrency = normalizeCurrency(currency) || DEFAULT_CURRENCY;
  const stamp = formatUtcStamp(blockTimestamp);
  let showedFiatEstimate = false;
  let message = `${titleLine ?? `🚨 ${DISPLAY_NAME}`}\n\n`;
  message += `📋 Activity: ${activity.summary}`;
  if (activity.detail) {
    for (const line of String(activity.detail).split("\n")) {
      if (line) {
        message += `\n   ${line}`;
      }
    }
  }
  message += "\n\n";
  message += `📅 Date: ${stamp.date}\n`;
  message += `⏰ Time: ${stamp.time}\n`;

  const byAddress = nicknameByAddress(chatWatches);
  let usedRflrWflrEstimate = false;
  const attributions = new Set();
  for (const transfer of tokenTransfers) {
    const direction = internalWalletTransfer
      ? "Transferred"
      : transfer.to === watch.address.toLowerCase()
        ? "Received"
        : "Sent";
    const sendDisplay = formatAddressLabel(transfer.from, watch, byAddress);
    const receiveDisplay = formatAddressLabel(transfer.to, watch, byAddress);
    const priceInfo = prices?.get(transfer) || null;
    let fiatSuffix = "";
    if (priceInfo?.price) {
      const priceCurrency = normalizeCurrency(priceInfo.currency) || displayCurrency;
      fiatSuffix = formatFiatEstimate(transfer.amount, priceInfo.price, priceCurrency);
      if (fiatSuffix) {
        showedFiatEstimate = true;
      }
      const attribution =
        priceInfo.sourceAttribution ||
        priceSourceAttribution(priceInfo.source);
      if (attribution) {
        attributions.add(attribution);
      }
      if (priceInfo.estimatedFromWflr) {
        usedRflrWflrEstimate = true;
      }
    }
    message += `🪙 ${direction} ${transfer.amount} ${transfer.symbol}${fiatSuffix}\n`;
    message += `📤 Send Address: ${sendDisplay}\n`;
    message += `📥 Receive Address: ${receiveDisplay}\n\n`;
  }

  const feeWatch = internalWalletTransfer ? tx.from?.toLowerCase() : watch.address;
  let feeLine = formatTxFeeLine({
    tx,
    receipt,
    watchAddress: feeWatch,
    flrPriceInfo,
    currency: displayCurrency,
  });
  if (feeLine && internalWalletTransfer) {
    const payerLabel = formatAddressLabel(tx.from, watch, byAddress);
    feeLine = `${feeLine} (paid by ${payerLabel})`;
  }
  if (feeLine) {
    message += `${feeLine}\n`;
    if (feeLine.includes("(~")) {
      showedFiatEstimate = true;
    }
  }
  for (const line of formatTxExplorerLines({
    hash: tx.hash,
    activity,
    idLabel: "Tx hash",
  })) {
    message += `${line}\n`;
  }
  message += "\n";

  if (usedRflrWflrEstimate) {
    message += `ℹ️ ${RFLR_PRICE_NOTE}\n`;
  }
  for (const line of attributions) {
    message += `ℹ️ ${line}\n`;
  }
  if (showedFiatEstimate) {
    message += `ℹ️ ${FIAT_AT_CURRENT_NOTE}\n`;
  }
  return message;
}

/**
 * Claim, send with retries, mark sent.
 * A failed send leaves the claim unsent and throws so the cursor stays put.
 */
async function deliverAlert({
  store,
  send,
  chatId,
  txHash,
  watchAddress,
  text,
  dryRun = isDryRun(),
  sleepFn,
}) {
  const claimed = await store.claimNotification(chatId, txHash, watchAddress || "");
  if (!claimed) {
    return { status: "duplicate" };
  }
  try {
    if (dryRun) {
      log.info("dry run alert", { chatId: String(chatId), txHash });
    } else {
      await sendWithRetry(() => send(chatId, text), { sleep: sleepFn });
    }
    await store.markNotificationSent(chatId, txHash, watchAddress || "");
    return { status: dryRun ? "dry_run" : "sent" };
  } catch (err) {
    log.error("alert send failed; leaving notification unsent", {
      chatId: String(chatId),
      txHash,
      error: err.message,
      fatalChat: isFatalTelegramChatError(err),
    });
    throw err;
  }
}

module.exports = {
  formatUtcStamp,
  telegramRetryAfterSeconds,
  isFatalTelegramChatError,
  isRetryableSendError,
  sendWithRetry,
  formatAlertMessage,
  deliverAlert,
  FIAT_AT_CURRENT_NOTE,
};
