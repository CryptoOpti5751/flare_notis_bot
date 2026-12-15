require("dotenv").config();
const TelegramBot = require("node-telegram-bot-api");

function createBot(token = process.env.TELEGRAM_BOT_TOKEN) {
  if (!token) {
    throw new Error("TELEGRAM_BOT_TOKEN is not set");
  }
  return new TelegramBot(token, { polling: false });
}

module.exports = { createBot };
