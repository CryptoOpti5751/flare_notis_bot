const assert = require("assert");
const { openStore } = require("../db");
const { maybePruneOldNotifications } = require("../retention");

function dbRun(db, sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function onRun(err) {
      if (err) {
        reject(err);
        return;
      }
      resolve({ changes: this.changes });
    });
  });
}

async function testForgetClearsChatOnly() {
  const store = await openStore(":memory:");
  const addr = "0x" + "11".repeat(20);
  await store.addWatch("10", addr, "a");
  await store.addWatch("20", "0x" + "22".repeat(20), "b");
  await store.claimNotification("10", "0x" + "aa".repeat(32));
  await store.markNotificationSent("10", "0x" + "aa".repeat(32));

  const cleared = await store.clearChatData("10");
  assert.strictEqual(cleared.watchesRemoved, 1);
  assert.strictEqual(cleared.notificationsRemoved, 1);
  assert.strictEqual((await store.listWatches("10")).length, 0);
  assert.strictEqual((await store.listWatches("20")).length, 1);
  await store.close();
}

async function testNotificationRetention() {
  const prev = process.env.NOTIFICATION_RETENTION_DAYS;
  process.env.NOTIFICATION_RETENTION_DAYS = "30";
  const store = await openStore(":memory:");
  const old = Date.now() - 40 * 24 * 60 * 60 * 1000;
  const db = store.db;
  const hashOld = "0x" + "bb".repeat(32);
  const hashNew = "0x" + "cc".repeat(32);
  await dbRun(
    db,
    "INSERT INTO notified_transactions (chatId, txHash, notifiedAt, sent) VALUES (?, ?, ?, 1)",
    ["1", hashOld, old]
  );
  await dbRun(
    db,
    "INSERT INTO notified_transactions (chatId, txHash, notifiedAt, sent) VALUES (?, ?, ?, 1)",
    ["1", hashNew, Date.now()]
  );

  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const { removed } = await store.pruneSentNotificationsBefore(cutoff);
  assert.strictEqual(removed, 1);

  const result = await maybePruneOldNotifications(store, Date.now());
  assert.strictEqual(result.skipped, false);

  if (prev === undefined) {
    delete process.env.NOTIFICATION_RETENTION_DAYS;
  } else {
    process.env.NOTIFICATION_RETENTION_DAYS = prev;
  }
  await store.close();
}

async function main() {
  await testForgetClearsChatOnly();
  await testNotificationRetention();
  console.log("forget.test.js: all assertions passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});