function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isDryRun() {
  const value = String(process.env.DRY_RUN || "").toLowerCase();
  return value === "1" || value === "true" || value === "yes";
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const parts = [];
  if (days) parts.push(`${days}d`);
  if (hours || days) parts.push(`${hours}h`);
  parts.push(`${minutes}m`);
  parts.push(`${secs}s`);
  return parts.join(" ");
}

module.exports = {
  sleep,
  isDryRun,
  formatDuration,
};
