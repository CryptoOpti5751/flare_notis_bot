const assert = require("assert");
const { openStore } = require("../db");
const {
  normalizeCurrency,
  formatFiatEstimate,
  DEFAULT_CURRENCY,
} = require("../currency");

async function testDbAlertCurrency() {
  const store = await openStore(":memory:");
  assert.strictEqual(await store.getAlertCurrency("1"), DEFAULT_CURRENCY);
  const bad = await store.setAlertCurrency("1", "zzz");
  assert.strictEqual(bad.ok, false);
  const ok = await store.setAlertCurrency("1", "EUR");
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(ok.currency, "eur");
  assert.strictEqual(await store.getAlertCurrency("1"), "eur");
  await store.clearChatData("1");
  assert.strictEqual(await store.getAlertCurrency("1"), DEFAULT_CURRENCY);
  await store.close();
}

function testNormalizeAndFormat() {
  assert.strictEqual(normalizeCurrency(" USD "), "usd");
  assert.strictEqual(normalizeCurrency("foo"), null);
  assert.strictEqual(formatFiatEstimate("2", 0.5, "usd"), " (~$1.00 USD)");
  assert.ok(formatFiatEstimate("2", 0.5, "eur").includes("EUR"));
}

async function main() {
  testNormalizeAndFormat();
  await testDbAlertCurrency();
  console.log("currency.test.js: all assertions passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});