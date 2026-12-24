const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const sqlite3 = require("sqlite3").verbose();
const { openStore } = require("../db");
const {
  computeScanRange,
  processRange,
  runPoll,
  pollDelayMs,
  resetWatcherForTests,
} = require("../flareWatcher");

function providerFor(head, blocks) {
  return {
    async getBlockNumber() {
      return head;
    },
    async getLogs() {
      return [];
    },
    async getBlock(number) {
      if (blocks && blocks.get(number) === null) {
        return null;
      }
      return {
        number,
        timestamp: 1_700_000_000 + number,
        transactions: [],
      };
    },
  };
}

function testPollDelayMs() {
  const poll = process.env.POLL_INTERVAL_MS;
  const catchup = process.env.POLL_CATCHUP_INTERVAL_MS;
  process.env.POLL_INTERVAL_MS = "30000";
  delete process.env.POLL_CATCHUP_INTERVAL_MS;
  assert.strictEqual(pollDelayMs({ ok: true, lag: 0, capped: false }), 30_000);
  assert.strictEqual(pollDelayMs({ ok: true, lag: 5, capped: false }), 2_000);
  assert.strictEqual(pollDelayMs({ ok: true, lag: 0, capped: true }), 2_000);
  process.env.POLL_CATCHUP_INTERVAL_MS = "500";
  assert.strictEqual(pollDelayMs({ ok: true, lag: 1 }), 500);
  if (poll == null) {
    delete process.env.POLL_INTERVAL_MS;
  } else {
    process.env.POLL_INTERVAL_MS = poll;
  }
  if (catchup == null) {
    delete process.env.POLL_CATCHUP_INTERVAL_MS;
  } else {
    process.env.POLL_CATCHUP_INTERVAL_MS = catchup;
  }
}

async function testRangeMath() {
  const first = computeScanRange(null, 500, 10);
  assert.strictEqual(first.seed, 499);
  assert.strictEqual(first.from, 500);
  assert.strictEqual(first.to, 500);
  assert.strictEqual(first.empty, false);

  const caughtUp = computeScanRange(500, 500, 10);
  assert.strictEqual(caughtUp.empty, true);

  const capped = computeScanRange(100, 250, 10);
  assert.strictEqual(capped.from, 101);
  assert.strictEqual(capped.to, 110);
  assert.strictEqual(capped.capped, true);
}

async function testCursorPersistsAndCatchupIsCapped() {
  resetWatcherForTests();
  const store = await openStore(":memory:");
  assert.strictEqual(await store.getLastProcessedBlock(), null);

  const provider = providerFor(20);
  const rpcCall = async (fn) => fn(provider);
  const first = await runPoll({
    store,
    rpcCall,
    fetchInternal: async () => [],
    cap: 10,
    bot: null,
  });
  assert.strictEqual(first.ok, true);
  assert.strictEqual(await store.getLastProcessedBlock(), 20);

  await store.setLastProcessedBlock(5);
  const second = await runPoll({
    store,
    rpcCall: async (fn) => fn(providerFor(20)),
    fetchInternal: async () => [],
    cap: 3,
    bot: null,
  });
  assert.strictEqual(second.ok, true);
  assert.strictEqual(second.capped, true);
  assert.strictEqual(await store.getLastProcessedBlock(), 8);
  await store.close();
  resetWatcherForTests();
}

async function testNullBlockDoesNotAdvanceCursor() {
  const store = await openStore(":memory:");
  await store.setLastProcessedBlock(6);
  const blocks = new Map([[7, null]]);
  const provider = providerFor(8, blocks);
  await assert.rejects(
    () =>
      processRange({
        from: 7,
        to: 8,
        store,
        rpcCall: async (fn) => fn(provider),
        send: async () => {},
        fetchInternal: async () => [],
        watches: [],
      }),
    (err) => err.code === "NULL_BLOCK"
  );
  assert.strictEqual(await store.getLastProcessedBlock(), 6);
  await store.close();
}

function openRaw(file) {
  return new Promise((resolve, reject) => {
    const db = new sqlite3.Database(file, (err) => (err ? reject(err) : resolve(db)));
  });
}

function rawRun(db, sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, (err) => (err ? reject(err) : resolve()));
  });
}

async function testExistingClaimsStaySentAfterMigration() {
  const file = path.join(os.tmpdir(), `flare-mig-${process.pid}-${Date.now()}.db`);
  const raw = await openRaw(file);
  await rawRun(
    raw,
    `CREATE TABLE notified_transactions (
      chatId TEXT,
      txHash TEXT,
      notifiedAt INTEGER,
      UNIQUE(chatId, txHash)
    )`
  );
  await rawRun(
    raw,
    "INSERT INTO notified_transactions (chatId, txHash, notifiedAt) VALUES ('9', '0xabc', 1)"
  );
  await rawRun(
    raw,
    `CREATE TABLE watchers (
      chatId TEXT,
      address TEXT,
      nickname TEXT,
      UNIQUE(chatId, address)
    )`
  );
  await rawRun(
    raw,
    "INSERT INTO watchers (chatId, address, nickname) VALUES ('9', '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'kept')"
  );
  await new Promise((resolve, reject) => raw.close((err) => (err ? reject(err) : resolve())));

  const store = await openStore(file);
  assert.strictEqual(await store.claimNotification("9", "0xabc"), false);
  const watches = await store.listWatches("9");
  assert.strictEqual(watches.length, 1);
  assert.strictEqual(watches[0].nickname, "kept");
  await store.close();
  fs.unlinkSync(file);
}

async function main() {
  testPollDelayMs();
  await testRangeMath();
  await testCursorPersistsAndCatchupIsCapped();
  await testNullBlockDoesNotAdvanceCursor();
  await testExistingClaimsStaySentAfterMigration();
  console.log("cursor.test.js: all assertions passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
