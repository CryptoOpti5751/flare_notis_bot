const assert = require("assert");
const { openStore } = require("../db");
const {
  formatWeeklyReport,
  reportIsDue,
  reportIntervalMs,
  maybeSendWeeklyReport,
} = require("../report");

async function testReportCountersPersist() {
  const store = await openStore(":memory:");
  await store.bumpCounter("restarts", 1);
  await store.bumpCounter("errors", 2);
  await store.bumpCounter("rpc_failures", 4);
  await store.bumpCounter("rpc_fallbacks", 1);
  await store.noteBlockLag(80);
  await store.noteBlockLag(20);
  const stats = await store.getReportStats();
  assert.strictEqual(stats.restarts, 1);
  assert.strictEqual(stats.errors, 2);
  assert.strictEqual(stats.rpcFailures, 4);
  assert.strictEqual(stats.rpcFallbacks, 1);
  assert.strictEqual(stats.maxLag, 80);
  const text = formatWeeklyReport(stats, 90);
  assert.ok(text.includes("Alerts sent: 0"));
  assert.ok(text.includes("RPC failures: 4"));
  assert.ok(text.includes("Max block lag: 80"));
  assert.ok(text.includes("Uptime:"));

  const sent = [];
  const previousAdmin = process.env.ADMIN_CHAT_ID;
  const previousDry = process.env.DRY_RUN;
  delete process.env.DRY_RUN;
  process.env.ADMIN_CHAT_ID = "42";
  const seeded = await maybeSendWeeklyReport(
    { sendMessage: async (chatId, body) => sent.push({ chatId, body }) },
    store,
    1_000
  );
  assert.strictEqual(seeded.sent, false);
  assert.strictEqual(reportIsDue(1_000, 1_000 + 1000, reportIntervalMs()), false);
  const due = await maybeSendWeeklyReport(
    { sendMessage: async (chatId, body) => sent.push({ chatId, body }) },
    store,
    1_000 + reportIntervalMs()
  );
  assert.strictEqual(due.sent, true);
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(String(sent[0].chatId), "42");
  const after = await store.getReportStats();
  assert.strictEqual(after.errors, 0);
  assert.strictEqual(after.maxLag, 0);
  if (previousAdmin == null) {
    delete process.env.ADMIN_CHAT_ID;
  } else {
    process.env.ADMIN_CHAT_ID = previousAdmin;
  }
  if (previousDry == null) {
    delete process.env.DRY_RUN;
  } else {
    process.env.DRY_RUN = previousDry;
  }
  await store.close();
}

async function main() {
  await testReportCountersPersist();
  console.log("report.test.js: all assertions passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
