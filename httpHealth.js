const http = require("http");

let shuttingDown = false;

function markShuttingDown() {
  shuttingDown = true;
}

function isShuttingDown() {
  return shuttingDown;
}

function startHealthServer(port) {
  const server = http.createServer((req, res) => {
    const pathOnly = (req.url || "/").split("?")[0];
    if (req.method === "GET" && pathOnly === "/health") {
      const down = isShuttingDown();
      const body = JSON.stringify({
        ok: !down,
        status: down ? "shutting_down" : "ok",
        uptimeSec: Math.floor(process.uptime()),
      });
      res.writeHead(down ? 503 : 200, { "content-type": "application/json" });
      res.end(body);
      return;
    }
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: false }));
  });
  server.listen(port, "0.0.0.0");
  return server;
}

function resetHealthForTests() {
  shuttingDown = false;
}

module.exports = {
  startHealthServer,
  markShuttingDown,
  isShuttingDown,
  resetHealthForTests,
};
