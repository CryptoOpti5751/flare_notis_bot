const assert = require("assert");
const { redactEthereumAddress, redactChatId } = require("../log");

function testRedactHelpers() {
  const addr = "0x" + "ab".repeat(20);
  assert.strictEqual(redactEthereumAddress(addr), `0xabab…abab`);
  assert.strictEqual(redactEthereumAddress("not-an-address"), "[address]");
  assert.strictEqual(redactChatId("123456789"), "chat:…6789");
  assert.strictEqual(redactChatId(""), "[chat]");
}

function main() {
  testRedactHelpers();
  console.log("logRedact.test.js: all assertions passed");
}

main();