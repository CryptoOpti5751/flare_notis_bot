const assert = require("assert");
const http = require("http");
const {
  startHealthServer,
  markShuttingDown,
  resetHealthForTests,
} = require("../httpHealth");

function get(port, path) {
  return new Promise((resolve, reject) => {
    const req = http.get({ hostname: "127.0.0.1", port, path }, (res) => {
      let body = "";
      res.on("data", (chunk) => {
        body += chunk;
      });
      res.on("end", () => resolve({ status: res.statusCode, body }));
    });
    req.on("error", reject);
  });
}

async function main() {
  resetHealthForTests();
  const server = startHealthServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const port = server.address().port;
  const ok = await get(port, "/health");
  assert.strictEqual(ok.status, 200);
  const parsed = JSON.parse(ok.body);
  assert.strictEqual(parsed.ok, true);
  assert.strictEqual(parsed.status, "ok");
  const missing = await get(port, "/nope");
  assert.strictEqual(missing.status, 404);
  markShuttingDown();
  const down = await get(port, "/health");
  assert.strictEqual(down.status, 503);
  assert.strictEqual(JSON.parse(down.body).status, "shutting_down");
  await new Promise((resolve) => server.close(resolve));
  resetHealthForTests();
  console.log("httpHealth.test.js: all assertions passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
