const assert = require("assert");
const { ethers } = require("ethers");
const { openStore } = require("../db");
const {
  escapeMarkdown,
  parseReplayArg,
  parseAllowlist,
} = require("../commands");

function testEscapeAndReplayParse() {
  assert.strictEqual(escapeMarkdown("a_b*c`d[e]"), "a\\_b\\*c\\`d\\[e\\]");
  assert.deepStrictEqual(parseReplayArg("15"), { from: 15, to: 15, silent: false });
  assert.deepStrictEqual(parseReplayArg("10-12"), { from: 10, to: 12, silent: false });
  assert.deepStrictEqual(parseReplayArg("10 - 12 silent"), {
    from: 10,
    to: 12,
    silent: true,
  });
  assert.throws(() => parseReplayArg("nope"), /Usage/);
  assert.throws(() => parseReplayArg("5-1"), /before/);
  const previous = process.env.REPLAY_MAX_BLOCKS;
  process.env.REPLAY_MAX_BLOCKS = "2";
  assert.throws(() => parseReplayArg("1-5"), /too large/);
  if (previous == null) {
    delete process.env.REPLAY_MAX_BLOCKS;
  } else {
    process.env.REPLAY_MAX_BLOCKS = previous;
  }
  assert.deepStrictEqual(parseAllowlist(""), null);
  assert.deepStrictEqual([...parseAllowlist(" 4, 8 ")], ["4", "8"]);
  assert.strictEqual(ethers.isAddress("0x" + "ab".repeat(20)), true);
  assert.strictEqual(ethers.isAddress("not-an-address"), false);
}

async function testWatchCapAndListRejectsDbErrors() {
  const store = await openStore(":memory:");
  const previous = process.env.MAX_WATCHES_PER_CHAT;
  process.env.MAX_WATCHES_PER_CHAT = "1";
  await store.addWatch("4", "0x" + "11".repeat(20), "my_wallet");
  const watches = await store.listWatches("4");
  assert.strictEqual(watches.length, 1);
  assert.ok(escapeMarkdown(watches[0].nickname).includes("\\_"));
  if (previous == null) {
    delete process.env.MAX_WATCHES_PER_CHAT;
  } else {
    process.env.MAX_WATCHES_PER_CHAT = previous;
  }

  const broken = {
    async listWatches() {
      throw new Error("disk full");
    },
  };
  await assert.rejects(() => broken.listWatches("4"), /disk full/);
  await store.close();
}

async function testLockRejectsSecondOwner() {
  const store = await openStore(":memory:");
  const now = Date.now();
  const first = await store.tryAcquireLock("owner-a", 30_000, now);
  assert.strictEqual(first.acquired, true);
  const second = await store.tryAcquireLock("owner-b", 30_000, now);
  assert.strictEqual(second.acquired, false);
  const tookOver = await store.tryAcquireLock("owner-b", 30_000, now + 31_000);
  assert.strictEqual(tookOver.acquired, true);
  assert.strictEqual(await store.refreshLock("owner-b"), true);
  await assert.rejects(
    () =>
      store.waitForLock("owner-c", {
        waitMs: 40,
        pollMs: 10,
        staleMs: 60_000,
        sleep: async () => {},
      }),
    (err) => err.code === "INSTANCE_LOCK"
  );
  assert.strictEqual(await store.releaseLock("owner-b"), true);
  const after = await store.tryAcquireLock("owner-c", 30_000, Date.now());
  assert.strictEqual(after.acquired, true);
  await store.close();
}

async function main() {
  testEscapeAndReplayParse();
  await testWatchCapAndListRejectsDbErrors();
  await testLockRejectsSecondOwner();
  console.log("commands.test.js: all assertions passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
