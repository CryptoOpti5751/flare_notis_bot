const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const sqlite3 = require("sqlite3").verbose();
const { openStore } = require("../db");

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

async function testNormalizeDedupesAddressCasing() {
  const file = path.join(os.tmpdir(), `flare-w-${process.pid}-${Date.now()}.db`);
  const raw = await openRaw(file);
  await rawRun(
    raw,
    `CREATE TABLE watchers (
      chatId TEXT,
      address TEXT,
      nickname TEXT,
      UNIQUE(chatId, address)
    )`
  );
  const addr = "0x" + "ab".repeat(20);
  const mixed = `${addr.slice(0, 6)}${addr.slice(6, 8).toUpperCase()}${addr.slice(8)}`;
  await rawRun(
    raw,
    "INSERT INTO watchers (chatId, address, nickname) VALUES ('9', ?, 'Legacy')",
    [mixed]
  );
  await rawRun(
    raw,
    "INSERT INTO watchers (chatId, address, nickname) VALUES ('9', ?, NULL)",
    [addr.toLowerCase()]
  );
  await new Promise((resolve, reject) => raw.close((err) => (err ? reject(err) : resolve())));

  const store = await openStore(file);
  const watches = await store.listWatches("9");
  assert.strictEqual(watches.length, 1);
  assert.strictEqual(watches[0].nickname, "Legacy");
  await store.close();
  fs.unlinkSync(file);
}

async function testMergeAndList() {
  const store = await openStore(":memory:");
  const addr = "0x" + "cc".repeat(20);
  await store.addWatch("111", addr, "Old nick");
  await store.addWatch("222", addr, null);
  await store.addWatch("222", "0x" + "dd".repeat(20), "Only on 222");

  const { count } = await store.mergeAllWatchesIntoChat("111");
  assert.strictEqual(count, 2);
  const listed = await store.listWatches("111");
  assert.strictEqual(listed.length, 2);
  assert.strictEqual(listed[0].nickname, "Old nick");
  assert.strictEqual((await store.listWatches("222")).length, 0);
  assert.deepStrictEqual(await store.distinctWatchChatIds(), ["111"]);
  await store.close();
}

async function main() {
  await testNormalizeDedupesAddressCasing();
  await testMergeAndList();
  console.log("watchers.test.js: all assertions passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});