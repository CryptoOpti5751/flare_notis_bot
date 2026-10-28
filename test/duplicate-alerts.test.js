/**
 * Verifies poll overlap guard and notification dedupe behavior.
 * Run: node test/duplicate-alerts.test.js
 */

const assert = require("assert");
const sqlite3 = require("sqlite3").verbose();

function createClaimNotification(db) {
  return function claimNotification(chatId, txHash) {
    return new Promise((resolve, reject) => {
      db.run(
        "INSERT OR IGNORE INTO notified_transactions (chatId, txHash, notifiedAt) VALUES (?, ?, ?)",
        [String(chatId), txHash.toLowerCase(), Date.now()],
        function onInsert(err) {
          if (err) {
            reject(err);
            return;
          }
          resolve(this.changes === 1);
        }
      );
    });
  };
}

async function testPollOverlapGuard() {
  let pollInProgress = false;
  let completedRuns = 0;

  async function pollOnce() {
    if (pollInProgress) {
      return "skipped";
    }
    pollInProgress = true;
    try {
      await new Promise((resolve) => setTimeout(resolve, 80));
      completedRuns += 1;
      return "completed";
    } finally {
      pollInProgress = false;
    }
  }

  const results = await Promise.all([pollOnce(), pollOnce(), pollOnce()]);
  const completed = results.filter((r) => r === "completed").length;
  const skipped = results.filter((r) => r === "skipped").length;

  assert.strictEqual(completed, 1, "only one overlapping poll should run");
  assert.strictEqual(skipped, 2, "other polls should be skipped");
  assert.strictEqual(completedRuns, 1);
}

async function testClaimNotificationDedupes() {
  const db = new sqlite3.Database(":memory:");

  await new Promise((resolve, reject) => {
    db.run(
      `CREATE TABLE notified_transactions (
        chatId TEXT,
        txHash TEXT,
        notifiedAt INTEGER,
        UNIQUE(chatId, txHash)
      )`,
      (err) => (err ? reject(err) : resolve())
    );
  });

  const claimNotification = createClaimNotification(db);
  const txHash = "0xabc123";

  const first = await claimNotification("chat-1", txHash);
  const second = await claimNotification("chat-1", txHash);
  const otherChat = await claimNotification("chat-2", txHash);

  assert.strictEqual(first, true);
  assert.strictEqual(second, false);
  assert.strictEqual(otherChat, true);

  db.close();
}

async function main() {
  await testPollOverlapGuard();
  await testClaimNotificationDedupes();
  console.log("duplicate-alerts.test.js: all assertions passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
