const assert = require("assert");
const { shutdown } = require("../shutdown");
const { isShuttingDown, resetHealthForTests } = require("../httpHealth");

async function main() {
  resetHealthForTests();
  const calls = [];
  let polling = true;
  await shutdown("SIGTERM", {
    stopPolling: async () => {
      polling = false;
      calls.push("poll");
    },
    stopWatcher: async () => {
      calls.push("watch");
    },
    pollInProgress: () => false,
    clearTimers: async () => {
      calls.push("timers");
    },
    releaseLock: async () => {
      calls.push("lock");
    },
    closeServer: async () => {
      calls.push("http");
    },
    closeDb: async () => {
      calls.push("db");
    },
    exit: (code) => {
      calls.push(`exit:${code}`);
    },
    sleep: async () => {},
    graceMs: 0,
  });
  assert.strictEqual(polling, false);
  assert.deepStrictEqual(calls, ["poll", "watch", "timers", "lock", "http", "db", "exit:0"]);
  assert.strictEqual(isShuttingDown(), true);
  resetHealthForTests();
  console.log("shutdown.test.js: all assertions passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
