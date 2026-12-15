const log = require("./log");
const { formatDuration, isDryRun } = require("./util");

function reportIntervalMs(env = process.env) {
  if (env.WEEKLY_REPORT_INTERVAL_HOURS) {
    return Number(env.WEEKLY_REPORT_INTERVAL_HOURS) * 60 * 60 * 1000;
  }
  const days = Number(env.WEEKLY_REPORT_INTERVAL_DAYS || 7);
  return days * 24 * 60 * 60 * 1000;
}

function formatWeeklyReport(stats, uptimeSec = process.uptime()) {
  return [
    "🗓 Weekly bot report",
    `Alerts sent: ${stats.alerts}`,
    `Errors: ${stats.errors}`,
    `RPC failures: ${stats.rpcFailures}`,
    `RPC fallbacks: ${stats.rpcFallbacks}`,
    `Restarts: ${stats.restarts}`,
    `Max block lag: ${stats.maxLag}`,
    `Uptime: ${formatDuration(uptimeSec)}`,
  ].join("\n");
}

function reportIsDue(lastReportAt, now, intervalMs) {
  if (!lastReportAt) {
    return false;
  }
  return now - Number(lastReportAt) >= intervalMs;
}

async function maybeSendWeeklyReport(bot, store, now = Date.now()) {
  const chatId = process.env.ADMIN_CHAT_ID;
  if (!chatId || !bot) {
    return { sent: false, reason: "disabled" };
  }
  const last = await store.getState("last_report_at");
  if (!last) {
    await store.setState("last_report_at", now);
    return { sent: false, reason: "seeded" };
  }
  if (!reportIsDue(last, now, reportIntervalMs())) {
    return { sent: false, reason: "waiting" };
  }
  const stats = await store.getReportStats();
  const text = formatWeeklyReport(stats);
  if (!isDryRun()) {
    await bot.sendMessage(chatId, text);
  } else {
    log.info("weekly report dry run", { text });
  }
  await store.resetReportStats();
  await store.setState("last_report_at", now);
  log.info("weekly report sent");
  return { sent: true, text };
}

function startWeeklyReport({ bot, store }) {
  const timer = setInterval(() => {
    maybeSendWeeklyReport(bot, store).catch((err) => {
      log.error("weekly report failed", { error: err.message });
    });
  }, Number(process.env.REPORT_CHECK_INTERVAL_MS || 60 * 60 * 1000));
  timer.unref?.();
  maybeSendWeeklyReport(bot, store).catch((err) => {
    log.error("weekly report failed", { error: err.message });
  });
  return () => clearInterval(timer);
}

module.exports = {
  reportIntervalMs,
  formatWeeklyReport,
  reportIsDue,
  maybeSendWeeklyReport,
  startWeeklyReport,
};
