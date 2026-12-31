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

/** Global watch/chat counts in /status — off unless SHOW_GLOBAL_BOT_METRICS is set. */
function showGlobalBotMetrics(chatId, env = process.env) {
  return isAdminChat(chatId, env) && truthyEnv("SHOW_GLOBAL_BOT_METRICS", env);
}

const PRIVACY_NOTICE = [
  "Privacy: use a private DM with this bot. We store your chat id, wallet addresses, and optional nicknames only to send alerts. Use /forget to delete all your data here.",
  "",
].join("\n");

function dmOnlyEnabled(env = process.env) {
  return truthyEnv("DM_ONLY", env);
}

function isPrivateTelegramChat(chat) {
  return Boolean(chat && String(chat.type) === "private");
}

/** When DM_ONLY is set, commands from groups/channels are rejected. */
function allowCommandInChat(msg, env = process.env) {
  if (!dmOnlyEnabled(env)) {
    return true;
  }
  return isPrivateTelegramChat(msg?.chat);
}

const DM_ONLY_REPLY =
  "This bot only works in a private chat. Open a direct message with me and use commands there (not in a group).";

function buildHelpText(chatId, env = process.env) {
  const lines = [
    "👋 Flare wallet alerts",
    "",
    PRIVACY_NOTICE,
    "/watch <address> [nickname] — track a wallet (nicknames are stored and shown in alerts)",
    "/unwatch <address> — stop tracking",
    "/list — your watched wallets",
    "/forget — delete all your watches and alert history for this chat",
    "/crosschain on|off [address] — C↔P export/import alerts (on by default for new watches)",
    "/crosschain status — link status and poller health",
    "(Alerts when enabled) validator staking rewards claimable on C-chain (R1), P-chain delegation active/unlock (S3/S4/S6)",
    "/setpaddress <0x> <P-address> — manual P-chain link if auto-link fails",
    "/currency [code|list] — fiat for alert estimates (default USD)",
  ];
  lines.push(
    "/status — cursor, lag, RPC, prices",
    "/health — one RPC check and one FLR price check",
    "/debugtx <txHash> [watchAddress] — classify a tx (no alert)",
    "/help — show this message"
  );
  return lines.join("\n");
}

module.exports = {
  getAdminChatId,
  isAdminChat,
  showGlobalBotMetrics,
  dmOnlyEnabled,
  isPrivateTelegramChat,
  allowCommandInChat,
  DM_ONLY_REPLY,
  PRIVACY_NOTICE,
  buildHelpText,
  truthyEnv,
};