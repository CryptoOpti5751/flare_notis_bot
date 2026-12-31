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
  DM_ONLY_REPLY,
  showGlobalBotMetrics,
} = require("./privacy");
const {
  buildHelpText,
  buildOnboardingText,
  getSetMyCommandsPayload,
} = require("./commandCatalog");
const { normalizeStoredPAddress } = require("./flareNetwork");
const { getCrossChainRuntime } = require("./crossChainWatcher");
const {
  setPending,
  getPending,
  clearPending,
  PENDING_WATCH,
  PENDING_SET_P,
} = require("./pendingChat");
const {
  buildReplyKeyboardMarkup,
  buildInlineMainMenu,
  buildForgetConfirmInline,
  buildCrosschainMenuInline,
  buildCrosschainPerWalletInline,
  buildCurrencyInline,
  buildUnwatchInline,
  parseCallbackData,
  replyActionForText,
} = require("./telegramMenus");

const BOT_SUFFIX = "(?:@\\w+)?";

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

function menuReplyOptions(extra = {}) {
  return {
    reply_markup: buildReplyKeyboardMarkup(),
    ...extra,
  };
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

function guardAsync(bot, fn) {
  return async (msg) => {
    if (!allowCommandInChat(msg)) {
      if (msg?.chat?.id != null) {
        await bot.sendMessage(msg.chat.id, DM_ONLY_REPLY);
      }
      return;
    }
    try {
      await fn(msg);
    } catch (err) {
      log.error("command failed", { error: err.message, chatId: msg?.chat?.id });
      if (msg?.chat?.id) {
        await bot
          .sendMessage(msg.chat.id, `❌ ${redact(err.message || "Command failed")}`)
          .catch(() => {});
      }
    }
  };
}

function registerCommands(bot, { store }) {
  async function sendWelcomeMenusFixed(chatId, text) {
    const body = text ?? buildHelpText(chatId);
    await bot.sendMessage(chatId, body, menuReplyOptions());
    await bot.sendMessage(chatId, "Quick actions:", {
      reply_markup: buildInlineMainMenu(),
    });
  }

  async function promptForgetConfirm(chatId) {
    await bot.sendMessage(
      chatId,
      "⚠️ Delete *all* watches and notification history for this chat? This cannot be undone.",
      {
        parse_mode: "Markdown",
        reply_markup: buildForgetConfirmInline(),
      }
    );
  }

  async function executeForget(chatId) {
    const { watchesRemoved, notificationsRemoved } = await store.clearChatData(chatId);
    if (watchesRemoved === 0 && notificationsRemoved === 0) {
      await bot.sendMessage(chatId, "No stored data for this chat.", menuReplyOptions());
      return;
    }
    await bot.sendMessage(
      chatId,
      `✅ Removed ${watchesRemoved} watch(es) and ${notificationsRemoved} notification record(s) for this chat.`,
      menuReplyOptions()
    );
  }

  async function handleWatchInput(chatId, rawLine) {
    const allow = parseAllowlist(process.env.WATCH_CHAT_ALLOWLIST);
    if (allow && !allow.has(String(chatId))) {
      await bot.sendMessage(chatId, "❌ This chat is not allowed to watch wallets.");
      return;
    }
    const parts = rawLine.trim().split(/\s+/);
    const rawAddress = parts[0];
    const nickname = parts.slice(1).join(" ") || null;
    if (!ethers.isAddress(rawAddress)) {
      await bot.sendMessage(
        chatId,
        "❌ Invalid address. Send a `0x` Flare wallet address (optional nickname after a space), or /cancel to stop.",
        { parse_mode: "Markdown" }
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
        clearPending(chatId);
        return;
      }
    }
    const { added } = await store.addWatch(chatId, address, nickname);
    clearPending(chatId);
    if (!added) {
      await bot.sendMessage(chatId, `Already watching ${address}`, menuReplyOptions());
      return;
    }
    const extra = nickname
      ? `✅ Now watching ${nickname} (${address}). Cross-chain alerts are on (use /crosschain off to disable).`
      : `✅ Now watching ${address}. Cross-chain alerts are on (use /crosschain off to disable).`;
    await bot.sendMessage(chatId, extra, menuReplyOptions());
  }

  async function applyCrossChain(chatId, address, enabled) {
    const updated = await store.setCrossChainAlerts(chatId, address, enabled);
    if (!updated) {
      await bot.sendMessage(chatId, `❌ ${address} is not on your watch list.`);
      return false;
    }
    await bot.sendMessage(
      chatId,
      enabled
        ? `✅ Cross-chain alerts enabled for ${address}.`
        : `✅ Cross-chain alerts disabled for ${address} (C-chain tx alerts unchanged).`
    );
    return true;
  }

  async function runCrosschainMode(chatId, mode, rawAddress) {
    if (!["on", "off", "status"].includes(mode)) {
      await bot.sendMessage(
        chatId,
        "Usage: /crosschain on|off [address] — or use the Cross-chain buttons."
      );
      return;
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
  }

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
      await bot.sendMessage(chatId, message, {
        parse_mode: "Markdown",
        ...menuReplyOptions(),
      });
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
      await bot.sendMessage(chatId, `📋 Your watched wallets\n\n${plain}`, menuReplyOptions());
    }
  }

  async function runList(chatId) {
    const watches = await store.listWatches(chatId);
    if (!watches.length) {
      await bot.sendMessage(
        chatId,
        "You are not watching any wallets yet.\nUse /watch <address> or tap Add wallet.",
        menuReplyOptions()
      );
      return;
    }
    await sendWatchList(chatId, watches);
  }

  async function runStatus(chatId) {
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
    await bot.sendMessage(chatId, lines.join("\n"), menuReplyOptions());
  }

  async function runHealth(chatId) {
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
    await bot.sendMessage(chatId, `${ok ? "✅" : "❌"} Health\n${rpcLine}\n${priceLine}`, menuReplyOptions());
  }

  async function runCurrency(chatId, arg) {
    const current = await store.getAlertCurrency(chatId);
    if (!arg) {
      await bot.sendMessage(
        chatId,
        [
          `Alert price estimates use ${currencyLabel(current)}.`,
          "Tap a code below or use /currency eur.",
          `/currency list — all supported: ${listSupportedCurrenciesText()}`,
        ].join("\n"),
        { reply_markup: buildCurrencyInline(current) }
      );
      return;
    }
    if (arg.toLowerCase() === "list") {
      await bot.sendMessage(
        chatId,
        `Supported currencies: ${listSupportedCurrenciesText()}\nCurrent: ${currencyLabel(current)}`,
        menuReplyOptions()
      );
      return;
    }
    const result = await store.setAlertCurrency(chatId, arg);
    if (!result.ok) {
      await bot.sendMessage(
        chatId,
        `❌ Unknown currency "${arg}". Use /currency list for supported codes.`,
        menuReplyOptions()
      );
      return;
    }
    await bot.sendMessage(
      chatId,
      `✅ Alert estimates will use ${currencyLabel(result.currency)}.`,
      menuReplyOptions()
    );
  }

  async function promptWatch(chatId) {
    setPending(chatId, PENDING_WATCH);
    await bot.sendMessage(
      chatId,
      "Send the wallet `0x` address to watch. Optional nickname after a space.\nExample: `0xabc… your-label`\n\nSend /cancel to stop.",
      { parse_mode: "Markdown" }
    );
  }

  async function promptUnwatchMenu(chatId) {
    const watches = await store.listWatches(chatId);
    if (!watches.length) {
      await bot.sendMessage(chatId, "No watches to remove.", menuReplyOptions());
      return;
    }
    await bot.sendMessage(chatId, "Tap a wallet to stop watching:", {
      reply_markup: buildUnwatchInline(watches),
    });
  }

  async function showCrosschainMenu(chatId) {
    const watches = await store.listWatches(chatId);
    if (!watches.length) {
      await bot.sendMessage(
        chatId,
        "No watches yet. Add a wallet first.",
        menuReplyOptions()
      );
      return;
    }
    await bot.sendMessage(chatId, "Cross-chain alerts (C↔P export/import):", {
      reply_markup: buildCrosschainMenuInline(),
    });
    await bot.sendMessage(chatId, "Or toggle per wallet:", {
      reply_markup: buildCrosschainPerWalletInline(watches),
    });
  }

  async function dispatchMenuAction(chatId, action) {
    switch (action) {
      case "help":
        await sendWelcomeMenusFixed(chatId);
        break;
      case "menu":
        await bot.sendMessage(chatId, "Quick actions:", {
          reply_markup: buildInlineMainMenu(),
        });
        break;
      case "list":
        await runList(chatId);
        break;
      case "status":
        await runStatus(chatId);
        break;
      case "health":
        await runHealth(chatId);
        break;
      case "watch":
        await promptWatch(chatId);
        break;
      case "unw":
        await promptUnwatchMenu(chatId);
        break;
      case "cur": {
        const current = await store.getAlertCurrency(chatId);
        await bot.sendMessage(chatId, `Choose alert currency (current: ${currencyLabel(current)}):`, {
          reply_markup: buildCurrencyInline(current),
        });
        break;
      }
      case "cc":
        await showCrosschainMenu(chatId);
        break;
      case "forget":
        await promptForgetConfirm(chatId);
        break;
      case "noop":
        break;
      default:
        break;
    }
  }

  async function handleCallbackQuery(query) {
    const msg = query.message;
    const chatId = msg?.chat?.id;
    if (chatId == null) {
      await bot.answerCallbackQuery(query.id);
      return;
    }
    if (!allowCommandInChat({ chat: msg.chat })) {
      await bot.answerCallbackQuery(query.id, { text: "DM only", show_alert: true });
      return;
    }
    const parsed = parseCallbackData(query.data);
    if (!parsed) {
      await bot.answerCallbackQuery(query.id);
      return;
    }
    try {
      if (parsed.kind === "menu") {
        await dispatchMenuAction(chatId, parsed.action);
        await bot.answerCallbackQuery(query.id);
        return;
      }
      if (parsed.kind === "forget") {
        if (parsed.confirm) {
          await executeForget(chatId);
        } else {
          await bot.sendMessage(chatId, "Cancelled — your data was not deleted.", menuReplyOptions());
        }
        await bot.answerCallbackQuery(query.id);
        return;
      }
      if (parsed.kind === "currency") {
        const code = normalizeCurrency(parsed.code);
        if (!code) {
          await bot.answerCallbackQuery(query.id, { text: "Unknown currency", show_alert: true });
          return;
        }
        await store.setAlertCurrency(chatId, code);
        await bot.sendMessage(
          chatId,
          `✅ Alert estimates will use ${currencyLabel(code)}.`,
          menuReplyOptions()
        );
        await bot.answerCallbackQuery(query.id);
        return;
      }
      if (parsed.kind === "crosschain") {
        if (parsed.op === "st") {
          await runCrosschainMode(chatId, "status");
        } else if (parsed.op === "t") {
          const watches = await store.listWatches(chatId);
          const index = Number(parsed.target);
          const watch = watches[index];
          if (!watch) {
            await bot.answerCallbackQuery(query.id, { text: "Wallet not found", show_alert: true });
            return;
          }
          const on =
            watch.cross_chain_alerts == null || Number(watch.cross_chain_alerts) !== 0;
          await applyCrossChain(chatId, watch.address, !on);
          const updated = await store.listWatches(chatId);
          await bot.editMessageReplyMarkup(buildCrosschainPerWalletInline(updated), {
            chat_id: chatId,
            message_id: msg.message_id,
          }).catch(() => {});
        } else if (parsed.op === "on" || parsed.op === "off") {
          await runCrosschainMode(chatId, parsed.op, parsed.target === "all" ? null : parsed.target);
        }
        await bot.answerCallbackQuery(query.id);
        return;
      }
      if (parsed.kind === "unwatch") {
        const watches = await store.listWatches(chatId);
        const watch = watches[parsed.index];
        if (!watch) {
          await bot.answerCallbackQuery(query.id, { text: "Wallet not found", show_alert: true });
          return;
        }
        await store.removeWatch(chatId, watch.address);
        await bot.sendMessage(chatId, `❌ Stopped watching ${watch.address}`, menuReplyOptions());
        await bot.answerCallbackQuery(query.id);
        return;
      }
      await bot.answerCallbackQuery(query.id);
    } catch (err) {
      log.error("callback_query failed", { error: err.message, chatId });
      await bot.answerCallbackQuery(query.id, { text: "Something went wrong", show_alert: true });
    }
  }

  async function handleReplyOrPendingMessage(msg) {
    if (!msg?.chat?.id || msg.text == null) {
      return;
    }
    if (!allowCommandInChat(msg)) {
      return;
    }
    const chatId = msg.chat.id;
    const text = String(msg.text).trim();
    if (!text || text.startsWith("/")) {
      return;
    }

    const replyAction = replyActionForText(text);
    if (replyAction) {
      if (replyAction === "help") {
        await sendWelcomeMenusFixed(chatId);
      } else if (replyAction === "list") {
        await runList(chatId);
      } else if (replyAction === "status") {
        await runStatus(chatId);
      } else if (replyAction === "health") {
        await runHealth(chatId);
      } else if (replyAction === "watch") {
        await promptWatch(chatId);
      } else if (replyAction === "unwatch") {
        await promptUnwatchMenu(chatId);
      } else if (replyAction === "currency") {
        await runCurrency(chatId, "");
      } else if (replyAction === "crosschain") {
        await showCrosschainMenu(chatId);
      } else if (replyAction === "forget") {
        await promptForgetConfirm(chatId);
      }
      return;
    }

    const pending = getPending(chatId);
    if (!pending) {
      return;
    }
    if (pending.type === PENDING_WATCH) {
      await handleWatchInput(chatId, text);
      return;
    }
    if (pending.type === PENDING_SET_P) {
      const cAddr = pending.data?.cAddress;
      try {
        const pAddress = normalizeStoredPAddress(text);
        await store.setWatchPAddress(chatId, cAddress, pAddress);
        await store.clearCrossChainStateForWatch(chatId, cAddress);
        clearPending(chatId);
        await bot.sendMessage(
          chatId,
          `✅ Linked ${cAddress} to P-chain address ${pAddress}.`,
          menuReplyOptions()
        );
      } catch (err) {
        await bot.sendMessage(chatId, `❌ ${err.message}`);
      }
    }
  }

  bot.onText(new RegExp(`\\/start${BOT_SUFFIX}`), guard(bot, async (msg) => {
    const chatId = msg.chat.id;
    const watches = await store.listWatches(chatId);
    const body = watches.length ? buildHelpText(chatId) : buildOnboardingText();
    await sendWelcomeMenusFixed(chatId, body);
  }));

  bot.onText(new RegExp(`\\/help${BOT_SUFFIX}`), guard(bot, async (msg) => {
    await sendWelcomeMenusFixed(msg.chat.id);
  }));

  bot.onText(new RegExp(`\\/cancel${BOT_SUFFIX}`), guard(bot, async (msg) => {
    clearPending(msg.chat.id);
    await bot.sendMessage(msg.chat.id, "Cancelled.", menuReplyOptions());
  }));

  bot.onText(new RegExp(`\\/watch${BOT_SUFFIX}(?:\\s+(.+))?`), guard(bot, async (msg, match) => {
    const chatId = msg.chat.id;
    const rest = match[1];
    if (!rest || !rest.trim()) {
      await promptWatch(chatId);
      return;
    }
    await handleWatchInput(chatId, rest);
  }));

  bot.onText(new RegExp(`\\/unwatch${BOT_SUFFIX}(?:\\s+(.+))?`), guard(bot, async (msg, match) => {
    const chatId = msg.chat.id;
    const rest = match[1];
    if (!rest || !rest.trim()) {
      await promptUnwatchMenu(chatId);
      return;
    }
    const rawAddress = rest.trim().split(/\s+/)[0];
    if (!ethers.isAddress(rawAddress)) {
      await bot.sendMessage(chatId, "❌ Invalid address.");
      return;
    }
    const address = rawAddress.toLowerCase();
    await store.removeWatch(chatId, address);
    await bot.sendMessage(chatId, `❌ Stopped watching ${address}`, menuReplyOptions());
  }));

  bot.onText(new RegExp(`\\/forget${BOT_SUFFIX}\\b`), guard(bot, async (msg) => {
    await promptForgetConfirm(msg.chat.id);
  }));

  bot.onText(
    new RegExp(`\\/crosschain${BOT_SUFFIX}(?:\\s+(\\S+)(?:\\s+(\\S+))?)?`),
    guard(bot, async (msg, match) => {
      const sub = match[1];
      if (!sub) {
        await showCrosschainMenu(msg.chat.id);
        return;
      }
      await runCrosschainMode(msg.chat.id, String(sub).toLowerCase(), match[2]);
    })
  );

  bot.onText(new RegExp(`\\/setpaddress${BOT_SUFFIX}\\s+(.+)?`), guard(bot, async (msg, match) => {
    const chatId = msg.chat.id;
    const rest = match[1];
    if (!rest || !rest.trim()) {
      await bot.sendMessage(
        chatId,
        "Usage: /setpaddress <0xAddress> <P-chainAddress>\nOr watch a wallet, tap it in /list, then link P-address when prompted (manual: send both in one line)."
      );
      return;
    }
    const parts = rest.trim().split(/\s+/);
    if (parts.length < 2) {
      setPending(chatId, PENDING_SET_P, { cAddress: parts[0].toLowerCase() });
      await bot.sendMessage(chatId, "Send the P-chain address for that wallet (or /cancel).");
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
    await bot.sendMessage(chatId, `✅ Linked ${address} to P-chain address ${pAddress}.`, menuReplyOptions());
  }));

  bot.onText(new RegExp(`\\/list${BOT_SUFFIX}\\b`), guard(bot, async (msg) => {
    await runList(msg.chat.id);
  }));

  bot.onText(new RegExp(`\\/currency${BOT_SUFFIX}(?:\\s+(\\S+))?`), guard(bot, async (msg, match) => {
    await runCurrency(msg.chat.id, match[1] ? String(match[1]).trim() : "");
  }));

  bot.onText(new RegExp(`\\/debugtx${BOT_SUFFIX}\\s+(.+)`), guard(bot, async (msg, match) => {
    const chatId = msg.chat.id;
    const parts = match[1].trim().split(/\s+/);
    const report = await debugTransaction(parts[0], {
      chatId,
      watchAddress: parts[1],
      store,
    });
    await bot.sendMessage(chatId, report, menuReplyOptions());
  }));

  bot.onText(new RegExp(`\\/status${BOT_SUFFIX}\\b`), guard(bot, async (msg) => {
    await runStatus(msg.chat.id);
  }));

  bot.onText(new RegExp(`\\/health${BOT_SUFFIX}\\b`), guard(bot, async (msg) => {
    await runHealth(msg.chat.id);
  }));

  bot.on("callback_query", (query) => {
    Promise.resolve(handleCallbackQuery(query)).catch((err) => {
      log.error("callback_query handler error", { error: err.message });
    });
  });

  bot.on(
    "message",
    guardAsync(bot, async (msg) => {
      await handleReplyOrPendingMessage(msg);
    })
  );

  const scope = process.env.DM_ONLY ? { type: "all_private_chats" } : { type: "default" };
  bot
    .setMyCommands(getSetMyCommandsPayload(), { scope })
  .then(() => log.info("telegram setMyCommands ok", { scope: scope.type }))
  .catch((err) => log.error("telegram setMyCommands failed", { error: err.message }));
}

module.exports = {
  buildHelpText,
  escapeMarkdown,
  parseAllowlist,
  priceHealthText,
  registerCommands,
  getSetMyCommandsPayload,
  parseCallbackData,
  replyActionForText,
};