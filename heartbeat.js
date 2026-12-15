const axios = require("axios");
const log = require("./log");

function startHeartbeat() {
  const url = process.env.HEARTBEAT_URL;
  if (!url) {
    return () => {};
  }
  const interval = Number(process.env.HEARTBEAT_INTERVAL_MS || 60_000);

  async function ping() {
    try {
      await axios.get(url, {
        timeout: Number(process.env.HTTP_TIMEOUT_MS || 10_000),
      });
      log.debug("heartbeat ok");
    } catch (err) {
      log.warn("heartbeat failed", { error: err.message });
    }
  }

  ping();
  const timer = setInterval(ping, interval);
  timer.unref?.();
  return () => clearInterval(timer);
}

module.exports = { startHeartbeat };
