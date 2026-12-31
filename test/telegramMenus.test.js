const assert = require("assert");
const {
  getSetMyCommandsPayload,
  buildHelpText,
  buildOnboardingText,
  REPLY_LABELS,
} = require("../commandCatalog");
const {
  parseCallbackData,
  replyActionForText,
  buildCurrencyInline,
} = require("../telegramMenus");
const { clearPendingForTests, setPending, getPending, PENDING_WATCH } = require("../pendingChat");

function testCatalog() {
  const cmds = getSetMyCommandsPayload();
  assert.ok(cmds.length >= 10);
  assert.ok(cmds.every((c) => c.command && c.description));
  const help = buildHelpText(1);
  assert.ok(help.includes("/watch"));
  assert.ok(help.includes("keypad"));
  const onboarding = buildOnboardingText();
  assert.ok(onboarding.includes("Get started:"));
  assert.ok(onboarding.includes("Add wallet"));
  assert.ok(!onboarding.includes("/debugtx"));
}

function testCallbacks() {
  assert.deepStrictEqual(parseCallbackData("m:list"), { kind: "menu", action: "list" });
  assert.deepStrictEqual(parseCallbackData("f:yes"), { kind: "forget", confirm: true });
  assert.deepStrictEqual(parseCallbackData("c:eur"), { kind: "currency", code: "eur" });
  assert.deepStrictEqual(parseCallbackData("cc:on:all"), {
    kind: "crosschain",
    op: "on",
    target: "all",
  });
  assert.deepStrictEqual(parseCallbackData("uw:2"), { kind: "unwatch", index: 2 });
}

function testReplyKeyboard() {
  assert.strictEqual(replyActionForText(REPLY_LABELS.list), "list");
  assert.strictEqual(replyActionForText(REPLY_LABELS.forget), "forget");
  assert.strictEqual(replyActionForText("hello"), null);
}

function testCurrencyInline() {
  const kb = buildCurrencyInline("usd");
  assert.ok(kb.inline_keyboard.length >= 2);
  const usdBtn = kb.inline_keyboard.flat().find((b) => b.callback_data === "c:usd");
  assert.ok(usdBtn.text.startsWith("✓"));
}

function testPending() {
  clearPendingForTests();
  setPending(42, PENDING_WATCH);
  assert.strictEqual(getPending(42).type, PENDING_WATCH);
  clearPendingForTests();
  assert.strictEqual(getPending(42), null);
}

function main() {
  testCatalog();
  testCallbacks();
  testReplyKeyboard();
  testCurrencyInline();
  testPending();
  console.log("telegramMenus.test.js: all assertions passed");
}

main();