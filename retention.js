const log = require("./log");

function notificationRetentionMs(env = process.env) {
  const days = Number(env.NOTIFICATION_RETENTION_DAYS ?? 90);
  if (!Number.isFinite(days) || days <= 0) {
    return null;
  }
  return days * 24 * 60 * 60 * 1000;
}

async function maybePruneOldNotifications(store, now = Date.now()) {
  const windowMs = notificationRetentionMs();
  if (!windowMs) {
    return { pruned: 0, skipped: true, reason: "disabled" };
  }
  const last = Number((await store.getState("last_notification_prune_at")) || 0);
  const minInterval = Number(process.env.NOTIFICATION_PRUNE_INTERVAL_MS || 60 * 60 * 1000);
  if (now - last < minInterval) {
    return { pruned: 0, skipped: true, reason: "throttled" };
  }
  const cutoff = now - windowMs;
  const { removed } = await store.pruneSentNotificationsBefore(cutoff);
  await store.setState("last_notification_prune_at", now);
  if (removed > 0) {
    log.info("pruned old notification dedupe rows", { removed });
  }
  return { pruned: removed, skipped: false };
}

module.exports = {
  notificationRetentionMs,
  maybePruneOldNotifications,
};