const { ethers } = require("ethers");
const log = require("./log");
const { redact } = require("./log");
const { rpcCall, getRpcStatus, formatRpcUserError } = require("./chain");
const { getTokenPriceInfo, getPriceSourceHealth, priceSourceAttribution } = require("./price");
const {
  currencyLabel,
  listSupportedCurrenciesText,
  normalizeCurrency,
} = require("./currency");
const { debugTransaction } = require("./debugTx");
const { getWatcherRuntime } = require("./flareWatcher");
const { formatDuration, isDryRun } = require("./util");
const {
  allowCommandInChat,
  buildHelpText,
  DM_ONLY_REPLY,
  showGlobalBotMetrics,
} = require("./privacy");
const { normalizeStoredPAddress } = require("./flareNetwork");
const { getCrossChainRuntime } = require("./crossChainWatcher");

function escapeMarkdown(text) {
  return String(text ?? "").replace(/([_*`\[\]])/g, "\\$1");
}

function parseAllowlist(value) {
  if (!value || !String(value).trim()) {
    return null;
  }
  return new Set(
    String(value)
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean)
  );
}

function priceHealthText(health) {
  function bit(entry) {
    if (!entry || entry.ok == null) {
      return "unknown";
    }
    return entry.ok ? "ok" : "down";
  }
  return `FTSO ${bit(health.ftso)}, CG ${bit(health.coingecko)}, DEX ${bit(health.dex)}`;
}

function guard(bot, handler) {
  return (msg, match) => {
    Promise.resolve()
      .then(async () => {
        if (!allowCommandInChat(msg)) {
          if (msg?.chat?.id != null) {
            await bot.sendMessage(msg.chat.id, DM_ONLY_REPLY);
          }
          return;
        }
        return handler(msg, match);
      })
      .catch((err) => {
        log.error("command failed", {
          error: err.message,
          chatId: msg?.chat?.id,
        });
        if (!msg?.chat?.id) {
          return;
        }
        bot
          .sendMessage(msg.chat.id, `❌ ${redact(err.message || "Command failed")}`)
          .catch((sendErr) => {
            log.error("command error reply failed", { error: sendErr.message });
          });
      });
  };
}

function registerCommands(bot, { store }) {
  bot.onText(/\/start/, guard(bot, async (msg) => {
    await bot.sendMessage(msg.chat.id, buildHelpText(msg.chat.id));
  }));

  bot.onText(/\/help/, guard(bot, async (msg) => {
    await bot.sendMessage(msg.chat.id, buildHelpText(msg.chat.id));
  }));

  bot.onText(/\/watch (.+)/, guard(bot, async (msg, match) => {
    const chatId = msg.chat.id;
    const allow = parseAllowlist(process.env.WATCH_CHAT_ALLOWLIST);
    if (allow && !allow.has(String(chatId))) {
      await bot.sendMessage(chatId, "❌ This chat is not allowed to watch wallets.");
      return;
    }

    const parts = match[1].trim().split(/\s+/);
    const rawAddress = parts[0];
    const nickname = parts.slice(1).join(" ") || null;
    if (!ethers.isAddress(rawAddress)) {
      await bot.sendMessage(
        chatId,
        "❌ Invalid address. Use a 0x Flare wallet address."
      );
      return;
    }
    const address = rawAddress.toLowerCase();
    const cap = Number(process.env.MAX_WATCHES_PER_CHAT || 0);
    if (Number.isFinite(cap) && cap > 0) {
      const existing = await store.listWatches(chatId);
      const already = existing.some((watch) => watch.address.toLowerCase() === address);
      if (!already && existing.length >= cap) {
        await bot.sendMessage(chatId, `❌ Watch cap reached (${cap} per chat).`);
        return;
      }
    }

    const { added } = await store.addWatch(chatId, address, nickname);
    if (!added) {
      await bot.sendMessage(chatId, `Already watching ${address}`);
      return;
    }
    if (nickname) {
      await bot.sendMessage(
        chatId,
        `✅ Now watching ${nickname} (${address}). Cross-chain alerts are on (use /crosschain off to disable).`
      );
    } else {
      await bot.sendMessage(
        chatId,
        `✅ Now watching ${address}. Cross-chain alerts are on (use /crosschain off to disable).`
      );
    }
  }));

  bot.onText(/\/unwatch (.+)/, guard(bot, async (msg, match) => {
    const chatId = msg.chat.id;
    const rawAddress = match[1].trim().split(/\s+/)[0];
    if (!ethers.isAddress(rawAddress)) {
      await bot.sendMessage(chatId, "❌ Invalid address.");
      return;
    }
    const address = rawAddress.toLowerCase();
    await store.removeWatch(chatId, address);
    await bot.sendMessage(chatId, `❌ Stopped watching ${address}`);
  }));

  bot.onText(/\/forget(?:@\w+)?\b/, guard(bot, async (msg) => {
    const chatId = msg.chat.id;
    const { watchesRemoved, notificationsRemoved } = await store.clearChatData(chatId);
    if (watchesRemoved === 0 && notificationsRemoved === 0) {
      await bot.sendMessage(chatId, "No stored data for this chat.");
      return;
    }
    await bot.sendMessage(
      chatId,
      `✅ Removed ${watchesRemoved} watch(es) and ${notificationsRemoved} notification record(s) for this chat.`
    );
  }));

  async function sendWatchList(chatId, watches) {
    let message = "📋 *Your Watched Wallets*\n\n";
    watches.forEach((watch, index) => {
      const number = `${index + 1}️⃣`;
      const cross =
        watch.cross_chain_alerts != null && Number(watch.cross_chain_alerts) === 0
          ? " (cross-chain off)"
          : "";
      if (watch.nickname) {
        message += `${number} *${escapeMarkdown(watch.nickname)}*${cross}\n`;
        message += `   ${watch.address}\n\n`;
      } else {
        message += `${number} ${watch.address}${cross}\n\n`;
      }
    });
    try {
      await bot.sendMessage(chatId, message, { parse_mode: "Markdown" });
    } catch (err) {
      log.warn("list markdown send failed, retrying plain", { error: err.message });
      const plain = watches
        .map((watch, index) => {
          const line = watch.nickname
            ? `${index + 1}. ${watch.nickname}\n   ${watch.address}`
            : `${index + 1}. ${watch.address}`;
          return line;
        })
        .join("\n\n");
      await bot.sendMessage(chatId, `📋 Your watched wallets\n\n${plain}`);
    }
  }

  bot.onText(/\/crosschain(?:@\w+)?\s+(\S+)(?:\s+(\S+))?/, guard(bot, async (msg, match) => {
    const chatId = msg.chat.id;
    const mode = String(match[1] || "").toLowerCase();
    const rawAddress = match[2];
    if (!["on", "off", "status"].includes(mode)) {
      await bot.sendMessage(
        chatId,
        "Usage: /crosschain on|off [address] — toggle C↔P export/import alerts for a watched wallet (default: all wallets in this chat)."
      );
      return;
    }
  async function applyCrossChain(chatId, address, enabled) {
    const updated = await store.setCrossChainAlerts(chatId, address, enabled);
    if (!updated) {
      await bot.sendMessage(chatId, `❌ ${address} is not on your watch list.`);
      return;
    }
    await bot.sendMessage(
      chatId,
      enabled
        ? `✅ Cross-chain alerts enabled for ${address}.`
        : `✅ Cross-chain alerts disabled for ${address} (C-chain tx alerts unchanged).`
    );
  }
    if (mode === "status") {
      const watches = await store.listWatches(chatId);
      if (!watches.length) {
        await bot.sendMessage(chatId, "No watches in this chat.");
        return;
      }
      const lines = watches.map((watch) => {
        const on = watch.cross_chain_alerts == null || Number(watch.cross_chain_alerts) !== 0;
        const link = watch.p_address ? "linked" : "not linked yet";
        return `${watch.address}: cross-chain ${on ? "on" : "off"}, P-chain ${link}`;
      });
      const cc = getCrossChainRuntime();
      lines.push(
        `Poller: ${cc.startedAt ? "running" : "not started"}, last poll: ${
          cc.lastPollAt ? new Date(cc.lastPollAt).toISOString() : "never"
        }`
      );
      await bot.sendMessage(chatId, lines.join("\n"));
      return;
    }
    const enabled = mode === "on";
    if (rawAddress) {
      if (!ethers.isAddress(rawAddress)) {
        await bot.sendMessage(chatId, "❌ Invalid address.");
        return;
      }
      await applyCrossChain(chatId, rawAddress.toLowerCase(), enabled);
      return;
    }
    const watches = await store.listWatches(chatId);
    if (!watches.length) {
      await bot.sendMessage(chatId, "No watches in this chat.");
      return;
    }
    let count = 0;
    for (const watch of watches) {
      const updated = await store.setCrossChainAlerts(chatId, watch.address, enabled);
      if (updated) {
        count += 1;
      }
    }
    await bot.sendMessage(
      chatId,
      `✅ Cross-chain alerts ${enabled ? "enabled" : "disabled"} for ${count} wallet(s).`
    );
  }));

  bot.onText(/\/setpaddress (.+)/, guard(bot, async (msg, match) => {
    const chatId = msg.chat.id;
    const parts = match[1].trim().split(/\s+/);
    if (parts.length < 2) {
      await bot.sendMessage(chatId, "Usage: /setpaddress <0xAddress> <P-chainAddress>");
      return;
    }
    const rawAddress = parts[0];
    const rawP = parts.slice(1).join(" ");
    if (!ethers.isAddress(rawAddress)) {
      await bot.sendMessage(chatId, "❌ Invalid C-chain address.");
      return;
    }
    const address = rawAddress.toLowerCase();
    const list = await store.listWatches(chatId);
    if (!list.some((watch) => watch.address.toLowerCase() === address)) {
      await bot.sendMessage(chatId, "❌ Watch that C-chain address first with /watch.");
      return;
    }
    let pAddress;
    try {
      pAddress = normalizeStoredPAddress(rawP);
    } catch (err) {
      await bot.sendMessage(chatId, `❌ ${err.message}`);
      return;
    }
    await store.setWatchPAddress(chatId, address, pAddress);
    await store.clearCrossChainStateForWatch(chatId, address);
    await bot.sendMessage(chatId, `✅ Linked ${address} to P-chain address ${pAddress}.`);
  }));

  bot.onText(/\/list(?:@\w+)?\b/, guard(bot, async (msg) => {
    const chatId = msg.chat.id;
    let watches = await store.listWatches(chatId);
    if (!watches.length) {
      await bot.sendMessage(
        chatId,
        "You are not watching any wallets yet.\nUse /watch <address> [nickname] to start."
      );
      return;
    }
    await sendWatchList(chatId, watches);
  }));

  bot.onText(/\/currency(?:@\w+)?(?:\s+(\S+))?/, guard(bot, async (msg, match) => {
    const chatId = msg.chat.id;
    const arg = match[1] ? String(match[1]).trim() : "";
    const current = await store.getAlertCurrency(chatId);
    if (!arg) {
      await bot.sendMessage(
        chatId,
        [
          `Alert price estimates use ${currencyLabel(current)}.`,
          "Change with /currency eur (or another code).",
          `/currency list — supported: ${listSupportedCurrenciesText()}`,
        ].join("\n")
      );
      return;
    }
    if (arg.toLowerCase() === "list") {
      await bot.sendMessage(
        chatId,
        `Supported currencies: ${listSupportedCurrenciesText()}\nCurrent: ${currencyLabel(current)}`
      );
      return;
    }
    const result = await store.setAlertCurrency(chatId, arg);
    if (!result.ok) {
      await bot.sendMessage(
        chatId,
        `❌ Unknown currency "${arg}". Use /currency list for supported codes.`
      );
      return;
    }
    await bot.sendMessage(
      chatId,
      `✅ Alert estimates will use ${currencyLabel(result.currency)}.`
    );
  }));

  bot.onText(/\/debugtx (.+)/, guard(bot, async (msg, match) => {
    const chatId = msg.chat.id;
    const parts = match[1].trim().split(/\s+/);
    const report = await debugTransaction(parts[0], {
      chatId,
      watchAddress: parts[1],
      store,
    });
    await bot.sendMessage(chatId, report);
  }));

  bot.onText(/\/status/, guard(bot, async (msg) => {
    const chatId = msg.chat.id;
    const head = await rpcCall((provider) => provider.getBlockNumber());
    const last = await store.getLastProcessedBlock();
    const lag = last == null ? null : Math.max(0, head - last);
    const rpc = getRpcStatus();
    const lastAlert = await store.getState("last_alert_at");
    const runtime = getWatcherRuntime();
    const lines = [
      "📊 Bot status",
      `Last processed block: ${last == null ? "none" : last}`,
      `Head: ${head}`,
      `Lag: ${lag == null ? "n/a" : lag} blocks`,
      `RPC: ${rpc.host || "not configured"}${rpc.role ? ` (${rpc.role})` : ""}`,
      `Last alert: ${
        lastAlert ? `${new Date(Number(lastAlert)).toISOString()} UTC` : "none"
      }`,
      `Your watches (this chat): ${await store.countWatches(chatId)}`,
      `Alert currency: ${currencyLabel(await store.getAlertCurrency(chatId))}`,
      `Price sources: ${priceHealthText(getPriceSourceHealth())}`,
      `Uptime: ${formatDuration(Math.floor((Date.now() - runtime.startedAt) / 1000))}`,
    ];
    if (showGlobalBotMetrics(chatId)) {
      const watches = await store.getAllWatches();
      lines.splice(
        lines.length - 2,
        0,
        `Total watches (all chats): ${watches.length}`,
        `Watch chat ids in DB: ${(await store.distinctWatchChatIds()).length}`
      );
    }
    if (isDryRun()) {
      lines.push("Mode: DRY_RUN");
    }
    await bot.sendMessage(chatId, lines.join("\n"));
  }));

  bot.onText(/\/health/, guard(bot, async (msg) => {
    const chatId = msg.chat.id;
    let ok = true;
    let rpcLine = "RPC: ok";
    let priceLine = "FLR price: unavailable";
    try {
      const head = await rpcCall((provider) => provider.getBlockNumber());
      rpcLine = `RPC head: ${head}`;
    } catch (err) {
      ok = false;
      rpcLine = `RPC: FAIL ${redact(formatRpcUserError(err))}`;
    }
    try {
      const alertCurrency = await store.getAlertCurrency(chatId);
      const info = await getTokenPriceInfo(null, true, alertCurrency);
      const attribution = info.sourceAttribution || priceSourceAttribution(info.source);
      priceLine = info.price
        ? `FLR price (${currencyLabel(alertCurrency)}): ${info.price}${
            attribution ? ` — ${attribution}` : ""
          }`
        : "FLR price: unavailable";
      if (!info.price) {
        ok = false;
      }
    } catch (err) {
      ok = false;
      priceLine = `FLR price: FAIL ${redact(err.message)}`;
    }
    await bot.sendMessage(chatId, `${ok ? "✅" : "❌"} Health\n${rpcLine}\n${priceLine}`);
  }));
}

module.exports = {
  buildHelpText,
  escapeMarkdown,
  parseAllowlist,
  priceHealthText,
  registerCommands,
};
