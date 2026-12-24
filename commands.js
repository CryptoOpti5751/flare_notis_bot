const { ethers } = require("ethers");
const log = require("./log");
const { redact } = require("./log");
const { rpcCall, getRpcStatus } = require("./chain");
const { getTokenPriceInfo, getPriceSourceHealth } = require("./price");
const { debugTransaction } = require("./debugTx");
const { replayRange, getWatcherRuntime } = require("./flareWatcher");
const { formatDuration, isDryRun } = require("./util");
const {
  allowClaimWatches,
  allowCommandInChat,
  buildHelpText,
  DM_ONLY_REPLY,
  showGlobalBotMetrics,
} = require("./privacy");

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

function parseReplayArg(raw) {
  const text = String(raw || "").trim();
  const silent = /\bsilent\b/i.test(text);
  const spec = text.replace(/\bsilent\b/gi, "").trim();
  let from;
  let to;
  const range = spec.match(/^(\d+)\s*-\s*(\d+)$/);
  const single = spec.match(/^(\d+)$/);
  if (range) {
    from = Number(range[1]);
    to = Number(range[2]);
  } else if (single) {
    from = Number(single[1]);
    to = from;
  } else {
    throw new Error("Usage: /replay <block> or /replay <from-to> [silent]");
  }
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0) {
    throw new Error("Replay blocks must be non-negative integers.");
  }
  if (to < from) {
    throw new Error("Replay end block is before the start block.");
  }
  const max = Number(process.env.REPLAY_MAX_BLOCKS || 20);
  if (to - from + 1 > max) {
    throw new Error(`Replay range is too large (max ${max} blocks).`);
  }
  return { from, to, silent };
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
      await bot.sendMessage(chatId, `✅ Now watching ${nickname} (${address})`);
    } else {
      await bot.sendMessage(chatId, `✅ Now watching ${address}`);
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

  async function sendWatchList(chatId, watches) {
    let message = "📋 *Your Watched Wallets*\n\n";
    watches.forEach((watch, index) => {
      const number = `${index + 1}️⃣`;
      if (watch.nickname) {
        message += `${number} *${escapeMarkdown(watch.nickname)}*\n`;
        message += `   ${watch.address}\n\n`;
      } else {
        message += `${number} ${watch.address}\n\n`;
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

  bot.onText(/\/list(?:@\w+)?\b/, guard(bot, async (msg) => {
    const chatId = msg.chat.id;
    let watches = await store.listWatches(chatId);
    if (!watches.length) {
      if (allowClaimWatches(chatId)) {
        const chatIds = await store.distinctWatchChatIds();
        const others = chatIds.filter((id) => id !== String(chatId).trim());
        if (others.length) {
          await bot.sendMessage(
            chatId,
            `No wallets are registered for *this* chat, but ${others.length} other chat(s) still have watches in the database.\n\nRun /claimwatches to merge them here (operator only).`,
            { parse_mode: "Markdown" }
          );
          return;
        }
      }
      await bot.sendMessage(
        chatId,
        "You are not watching any wallets yet.\nUse /watch <address> [nickname] to start."
      );
      return;
    }
    await sendWatchList(chatId, watches);
  }));

  bot.onText(/\/claimwatches(?:@\w+)?\b/, guard(bot, async (msg) => {
    const chatId = String(msg.chat.id).trim();
    if (!allowClaimWatches(chatId)) {
      await bot.sendMessage(chatId, "❌ This command is not available.");
      return;
    }
    const before = await store.listWatches(chatId);
    const chats = await store.distinctWatchChatIds();
    if (chats.length <= 1 && chats[0] === chatId) {
      await bot.sendMessage(
        chatId,
        before.length
          ? `All ${before.length} wallet(s) are already registered for this chat.`
          : "No watches to claim."
      );
      return;
    }
    const { count } = await store.mergeAllWatchesIntoChat(chatId);
    await bot.sendMessage(
      chatId,
      `✅ Merged watches into this chat. You now have ${count} unique wallet(s) here (duplicate addresses across chats were removed).`
    );
    const watches = await store.listWatches(chatId);
    if (watches.length) {
      await sendWatchList(chatId, watches);
    }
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
      rpcLine = `RPC: FAIL ${redact(err.message)}`;
    }
    try {
      const info = await getTokenPriceInfo(null, true);
      priceLine = info.price
        ? `FLR price: $${info.price} (${info.sourceLabel || "unknown"})`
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

  bot.onText(/\/replay(?:@\w+)?\s+(.+)/, guard(bot, async (msg, match) => {
    const chatId = msg.chat.id;
    const { from, to, silent } = parseReplayArg(match[1]);
    const watches = await store.listWatches(chatId);
    if (!watches.length) {
      await bot.sendMessage(chatId, "You are not watching any wallets yet.");
      return;
    }
    await bot.sendMessage(
      chatId,
      silent
        ? `Replaying blocks ${from}-${to} without sending alerts…`
        : `Replaying blocks ${from}-${to} to this chat…`
    );
    const { matched } = await replayRange({
      from,
      to,
      requesterChatId: chatId,
      silent,
      store,
      watches,
      send: (id, text) => bot.sendMessage(id, text),
    });
    if (silent || matched === 0) {
      await bot.sendMessage(
        chatId,
        silent
          ? `Replay ${from}-${to}: ${matched} alert(s), not sent.`
          : `Replay ${from}-${to}: no matching transfers.`
      );
    }
  }));
}

module.exports = {
  buildHelpText,
  escapeMarkdown,
  parseAllowlist,
  parseReplayArg,
  priceHealthText,
  registerCommands,
};
