require('dotenv').config();
const TelegramBot = require('node-telegram-bot-api');
const { addWatch, removeWatch, listWatches } = require('./db');

const bot = new TelegramBot(process.env.TELEGRAM_BOT_TOKEN, { polling: true });

bot.onText(/\/start/, msg => {
    bot.sendMessage(msg.chat.id, "👋 Send /watch <address> to track a wallet on Flare!");
});

bot.onText(/\/watch (.+)/, (msg, match) => {
    const chatId = msg.chat.id;
    // Split input into parts
    const parts = match[1].split(" ");

    const address = parts[0].toLowerCase();

    // Everything after the address becomes nickname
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


module.exports = bot;


