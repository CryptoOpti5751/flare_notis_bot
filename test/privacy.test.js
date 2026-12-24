const assert = require("assert");
const {
  allowCommandInChat,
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

async function testWatchesStayPerChatOnOpen() {
  const store = await openStore(":memory:");
  await store.addWatch("1", "0x" + "11".repeat(20), "a");
  await store.addWatch("2", "0x" + "22".repeat(20), "b");
  assert.strictEqual((await store.listWatches("1")).length, 1);
  assert.strictEqual((await store.listWatches("2")).length, 1);
  await store.close();
}

function testPrivacyHelpers() {
  const e = env({ ADMIN_CHAT_ID: "42" });
  assert.strictEqual(isAdminChat(42, e), true);
  assert.strictEqual(isAdminChat(43, e), false);
  assert.strictEqual(showGlobalBotMetrics(43, e), false);
  assert.strictEqual(showGlobalBotMetrics(42, e), false);
  assert.strictEqual(
    showGlobalBotMetrics(42, env({ ADMIN_CHAT_ID: "42", SHOW_GLOBAL_BOT_METRICS: "1" })),
    true
  );

  assert.ok(buildHelpText(42, e).includes("/forget"));
  assert.ok(!buildHelpText(42, e).includes("/replay"));
  assert.ok(buildHelpText(42, e).includes("Privacy:"));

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
  await testWatchesStayPerChatOnOpen();
  console.log("privacy.test.js: all assertions passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});