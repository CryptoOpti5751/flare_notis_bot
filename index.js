require('dotenv').config();
const TelegramBot = require('node-telegram-bot-api');
const { addWatch, removeWatch, listWatches } = require('./db');

const bot = new TelegramBot(process.env.TELEGRAM_BOT_TOKEN, { polling: true });

bot.onText(/\/start/, msg => {
    bot.sendMessage(msg.chat.id, "👋 Send /watch <address> to track a wallet on Flare!");
});

bot.onText(/\/watch (.+)/, async (msg, match) => {
    const address = match[1].trim().toLowerCase();
    await addWatch(msg.chat.id, address);
    bot.sendMessage(msg.chat.id, `✅ Watching ${address}`);
});

bot.onText(/\/unwatch (.+)/, async (msg, match) => {
    const address = match[1].trim().toLowerCase();
    await removeWatch(msg.chat.id, address);
    bot.sendMessage(msg.chat.id, `❌ Stopped watching ${address}`);
});

bot.onText(/\/list/, async msg => {
    const list = await listWatches(msg.chat.id);
    bot.sendMessage(msg.chat.id, list.length ? list.join('\n') : "No watched addresses.");
});

module.exports = bot;


