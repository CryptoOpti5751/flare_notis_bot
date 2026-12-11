const log = require("./log");
const { isDryRun } = require("./util");

const lastSent = new Map();

function resetAdminAlertsForTests() {
  lastSent.clear();
}

async function notifyAdmin(bot, key, text, options = {}) {
  const chatId = process.env.ADMIN_CHAT_ID;
  if (!chatId || !bot) {
    return false;
  }
  const interval = options.intervalMs ?? Number(process.env.ADMIN_ALERT_INTERVAL_MS || 30 * 60 * 1000);
  const now = options.now ?? Date.now();
  const previous = lastSent.get(key) || 0;
  if (now - previous < interval) {
    return false;
  }
  lastSent.set(key, now);
  if (isDryRun()) {
    log.warn("admin alert dry run", { key, text });
    return false;
  }
  try {
    await bot.sendMessage(chatId, text);
    log.info("admin alert sent", { key });
    return true;
  } catch (err) {
    log.error("admin alert failed", { key, error: err.message });
    return false;
  }
}

async function clearAdminCondition(bot, key, text) {
  if (!lastSent.has(key)) {
    return false;
  }
  lastSent.delete(key);
  return notifyAdmin(bot, `${key}-cleared`, text, { intervalMs: 0 });
}

module.exports = {
  notifyAdmin,
  clearAdminCondition,
  resetAdminAlertsForTests,
};
