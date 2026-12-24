const assert = require("assert");
const {
  allowClaimWatches,
  allowCommandInChat,
  allowConsolidateWatchesToAdmin,
  buildHelpText,
  dmOnlyEnabled,
  isAdminChat,
  isPrivateTelegramChat,
  showGlobalBotMetrics,
} = require("../privacy");
const { openStore } = require("../db");

function env(overrides = {}) {
  return { ...process.env, ...overrides };
}

async function testConsolidationOffByDefault() {
  const prevAdmin = process.env.ADMIN_CHAT_ID;
  const prevMerge = process.env.CONSOLIDATE_WATCHES_TO_ADMIN;
  delete process.env.CONSOLIDATE_WATCHES_TO_ADMIN;
  process.env.ADMIN_CHAT_ID = "99";
  const store = await openStore(":memory:");
  await store.addWatch("1", "0x" + "11".repeat(20), "a");
  await store.addWatch("2", "0x" + "22".repeat(20), "b");
  assert.strictEqual((await store.listWatches("1")).length, 1);
  assert.strictEqual((await store.listWatches("2")).length, 1);
  await store.close();
  process.env.ADMIN_CHAT_ID = prevAdmin;
  if (prevMerge === undefined) {
    delete process.env.CONSOLIDATE_WATCHES_TO_ADMIN;
  } else {
    process.env.CONSOLIDATE_WATCHES_TO_ADMIN = prevMerge;
  }
}

async function testConsolidationWhenEnabled() {
  const prevAdmin = process.env.ADMIN_CHAT_ID;
  const prevMerge = process.env.CONSOLIDATE_WATCHES_TO_ADMIN;
  process.env.ADMIN_CHAT_ID = "99";
  process.env.CONSOLIDATE_WATCHES_TO_ADMIN = "1";
  const store = await openStore(":memory:");
  await store.addWatch("1", "0x" + "11".repeat(20), "a");
  await store.addWatch("2", "0x" + "22".repeat(20), "b");
  await store.setState("watches_consolidated_v2", "0");
  const result = await store.consolidateWatchesToAdminIfNeeded();
  assert.strictEqual(result.merged, true);
  assert.strictEqual((await store.listWatches("99")).length, 2);
  assert.strictEqual((await store.listWatches("1")).length, 0);
  await store.close();
  process.env.ADMIN_CHAT_ID = prevAdmin;
  if (prevMerge === undefined) {
    delete process.env.CONSOLIDATE_WATCHES_TO_ADMIN;
  } else {
    process.env.CONSOLIDATE_WATCHES_TO_ADMIN = prevMerge;
  }
}

function testPrivacyHelpers() {
  const e = env({ ADMIN_CHAT_ID: "42" });
  assert.strictEqual(isAdminChat(42, e), true);
  assert.strictEqual(isAdminChat(43, e), false);
  assert.strictEqual(allowConsolidateWatchesToAdmin(e), false);
  assert.strictEqual(allowClaimWatches(42, e), false);
  assert.strictEqual(showGlobalBotMetrics(43, e), false);
  assert.strictEqual(showGlobalBotMetrics(42, e), true);

  const enabled = env({
    ADMIN_CHAT_ID: "42",
    CONSOLIDATE_WATCHES_TO_ADMIN: "true",
  });
  assert.strictEqual(allowClaimWatches(42, enabled), true);
  assert.strictEqual(allowClaimWatches(43, enabled), false);
  assert.ok(!buildHelpText(43, enabled).includes("/claimwatches"));
  assert.ok(buildHelpText(42, enabled).includes("/claimwatches"));

  const dm = env({ DM_ONLY: "1" });
  assert.strictEqual(dmOnlyEnabled(dm), true);
  assert.strictEqual(isPrivateTelegramChat({ type: "private" }), true);
  assert.strictEqual(isPrivateTelegramChat({ type: "supergroup" }), false);
  assert.strictEqual(allowCommandInChat({ chat: { type: "private", id: 1 } }, dm), true);
  assert.strictEqual(
    allowCommandInChat({ chat: { type: "group", id: -1 } }, dm),
    false
  );
  assert.strictEqual(
    allowCommandInChat({ chat: { type: "group", id: -1 } }, env({})),
    true
  );
}

async function main() {
  testPrivacyHelpers();
  await testConsolidationOffByDefault();
  await testConsolidationWhenEnabled();
  console.log("privacy.test.js: all assertions passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});