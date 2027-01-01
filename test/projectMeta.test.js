const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { DISPLAY_NAME, TAGLINE } = require("../projectMeta");

function main() {
  assert.strictEqual(DISPLAY_NAME, "Flare Address Notifications");
  const pkg = JSON.parse(
    fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf8")
  );
  assert.strictEqual(pkg.description, TAGLINE);
  assert.strictEqual(pkg.name, "flare_notis_bot");
  console.log("projectMeta.test.js: all assertions passed");
}

main();