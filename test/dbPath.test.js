const assert = require("assert");
const path = require("path");
const { resolveDbPath, CLOUD_DB_PATH } = require("../db");

const cwdDefault = path.resolve(process.cwd(), "watchers.db");

assert.strictEqual(
  resolveDbPath({ DB_PATH: "/data/watchers.db" }, () => true),
  "/data/watchers.db"
);
assert.strictEqual(
  resolveDbPath({ WATCHERS_DB_PATH: "/tmp/legacy.db" }, () => true),
  "/tmp/legacy.db"
);
assert.strictEqual(
  resolveDbPath(
    { DB_PATH: "/data/watchers.db", WATCHERS_DB_PATH: "/tmp/legacy.db" },
    () => true
  ),
  "/data/watchers.db"
);
assert.strictEqual(resolveDbPath({}, () => true), CLOUD_DB_PATH);
assert.strictEqual(resolveDbPath({}, () => false), cwdDefault);

console.log("dbPath.test.js: all assertions passed");
