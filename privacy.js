/**
 * Multi-tenant privacy defaults: user watches stay scoped to their Telegram chat.
 * Operator tools that touch all chats are opt-in or admin-only.
 */

function truthyEnv(name, env = process.env) {
  const value = String(env[name] ?? "").trim().toLowerCase();
  return value === "1" || value === "true" || value === "yes";
}

function getAdminChatId(env = process.env) {
  const id = String(env.ADMIN_CHAT_ID ?? "").trim();
  return id || null;
}

function isAdminChat(chatId, env = process.env) {
  const admin = getAdminChatId(env);
  if (!admin) {
    return false;
  }
  return String(chatId).trim() === admin;
}

/** @deprecated single-operator migration; off by default for public bots */
function allowConsolidateWatchesToAdmin(env = process.env) {
  return truthyEnv("CONSOLIDATE_WATCHES_TO_ADMIN", env);
}

function allowClaimWatches(chatId, env = process.env) {
  return isAdminChat(chatId, env) && allowConsolidateWatchesToAdmin(env);
}

function showGlobalBotMetrics(chatId, env = process.env) {
  return isAdminChat(chatId, env);
}

function buildHelpText(chatId, env = process.env) {
  const lines = [
    "👋 Flare wallet alerts",
    "",
    "/watch <address> [nickname] — track a wallet",
    "/unwatch <address> — stop tracking",
    "/list — your watched wallets",
  ];
  if (allowClaimWatches(chatId, env)) {
    lines.push(
      "/claimwatches — merge watches from other chats into this chat (operator only)"
    );
  }
  lines.push(
    "/status — cursor, lag, RPC, prices",
    "/health — one RPC check and one FLR price check",
    "/debugtx <txHash> [watchAddress] — classify a tx (no alert)",
    "/replay <block|from-to> [silent] — re-scan blocks to this chat",
    "/help — show this message"
  );
  return lines.join("\n");
}

module.exports = {
  getAdminChatId,
  isAdminChat,
  allowConsolidateWatchesToAdmin,
  allowClaimWatches,
  showGlobalBotMetrics,
  buildHelpText,
  truthyEnv,
};