const bot = require("./bot");
const { addWatch, removeWatch, listWatches } = require("./db");

const HELP_TEXT =
  "👋 Flare wallet alerts\n\n" +
  "/watch <address> [nickname] — track a wallet\n" +
  "/unwatch <address> — stop tracking\n" +
  "/list — your watched wallets\n" +
  "/debugtx <txHash> [watchAddress] — classify a tx (no alert)\n" +
  "/help — show this message";

bot.onText(/\/start/, (msg) => {
  bot.sendMessage(msg.chat.id, HELP_TEXT);
});

bot.onText(/\/help/, (msg) => {
  bot.sendMessage(msg.chat.id, HELP_TEXT);
});

bot.onText(/\/debugtx (.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  const parts = match[1].trim().split(/\s+/);
  const txHash = parts[0];
  const watchAddress = parts[1];

  const { debugTransaction } = require("./debugTx");

  try {
    const report = await debugTransaction(txHash, {
      chatId,
      watchAddress,
    });
    await bot.sendMessage(chatId, report);
  } catch (err) {
    await bot.sendMessage(chatId, `❌ ${err.message}`);
  }
});

bot.onText(/\/watch (.+)/, (msg, match) => {
  const chatId = msg.chat.id;
  const parts = match[1].split(" ");

  const address = parts[0].toLowerCase();
  const nickname = parts.slice(1).join(" ") || null;

  addWatch(chatId, address, nickname);

  if (nickname) {
    bot.sendMessage(chatId, `✅ Now watching ${nickname} (${address})`);
  } else {
    bot.sendMessage(chatId, `✅ Now watching ${address}`);
  }
});

bot.onText(/\/unwatch (.+)/, async (msg, match) => {
  const address = match[1].trim().toLowerCase();
  await removeWatch(msg.chat.id, address);
  bot.sendMessage(msg.chat.id, `❌ Stopped watching ${address}`);
});

bot.onText(/\/list/, async (msg) => {
  const chatId = msg.chat.id;

  const watches = await listWatches(chatId);

  if (!watches.length) {
    bot.sendMessage(chatId, "You are not watching any wallets yet.");
    return;
  }

  let message = "📋 *Your Watched Wallets*\n\n";

  watches.forEach((watch, index) => {
    const number = `${index + 1}️⃣`;

    if (watch.nickname) {
      message += `${number} *${watch.nickname}*\n`;
      message += `   ${watch.address}\n\n`;
    } else {
      message += `${number} ${watch.address}\n\n`;
    }
  });

  bot.sendMessage(chatId, message, { parse_mode: "Markdown" });
});

require("./flareWatcher");
