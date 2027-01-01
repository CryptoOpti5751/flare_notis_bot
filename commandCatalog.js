const { PRIVACY_NOTICE } = require("./privacy");
const { DISPLAY_NAME } = require("./projectMeta");

/** @typedef {{ command: string, menuDescription: string, helpLine: string, registerMenu?: boolean }} CommandSpec */

/** Single source for BotFather / setMyCommands descriptions and /help text. */
const COMMAND_SPECS = /** @type {CommandSpec[]} */ ([
  {
    command: "start",
    menuDescription: "Welcome and open the button menus",
    helpLine: "/start — welcome, buttons, and full command list",
    registerMenu: true,
  },
  {
    command: "help",
    menuDescription: "Show commands and button menus",
    helpLine: "/help — show commands and buttons",
    registerMenu: true,
  },
  {
    command: "watch",
    menuDescription: "Track a Flare wallet (0x address)",
    helpLine: "/watch <address> [nickname] — track a wallet (or tap Add wallet)",
    registerMenu: true,
  },
  {
    command: "unwatch",
    menuDescription: "Stop tracking a wallet",
    helpLine: "/unwatch <address> — stop tracking (or tap Remove wallet)",
    registerMenu: true,
  },
  {
    command: "list",
    menuDescription: "List wallets you are watching",
    helpLine: "/list — your watched wallets",
    registerMenu: true,
  },
  {
    command: "forget",
    menuDescription: "Delete all your data in this chat",
    helpLine: "/forget — delete watches and alert history (confirmation required)",
    registerMenu: true,
  },
  {
    command: "crosschain",
    menuDescription: "C↔P cross-chain alert toggles",
    helpLine:
      "/crosschain on|off [address] — export/import alerts (on by default for new watches)",
    registerMenu: true,
  },
  {
    command: "setpaddress",
    menuDescription: "Link C-chain watch to P-chain address",
    helpLine: "/setpaddress <0x> <P-address> — manual P-chain link if auto-link fails",
    registerMenu: true,
  },
  {
    command: "currency",
    menuDescription: "Fiat currency for alert price estimates",
    helpLine: "/currency [code|list] — fiat for alert estimates (default USD)",
    registerMenu: true,
  },
  {
    command: "status",
    menuDescription: "Bot cursor, lag, RPC, and uptime",
    helpLine: "/status — cursor, lag, RPC, prices, uptime",
    registerMenu: true,
  },
  {
    command: "health",
    menuDescription: "Quick RPC and FLR price check",
    helpLine: "/health — one RPC check and one FLR price check",
    registerMenu: true,
  },
  {
    command: "debugtx",
    menuDescription: "Classify a transaction (no alert)",
    helpLine: "/debugtx <txHash> [watchAddress] — classify a tx (no alert)",
    registerMenu: true,
  },
]);

const EXTRA_HELP_LINES = [
  "/crosschain status — per-watch link status and poller health",
  "(Alerts when enabled) validator staking rewards claimable on C-chain (R1), P-chain delegation active/unlock (S3/S4/S6)",
];

/** Reply keyboard labels (must match telegramMenus.REPLY_ACTIONS). */
const REPLY_LABELS = {
  list: "📋 List wallets",
  status: "📊 Status",
  health: "✅ Health",
  watch: "➕ Add wallet",
  unwatch: "➖ Remove wallet",
  currency: "💱 Currency",
  crosschain: "🔗 Cross-chain",
  help: "❓ Help",
  forget: "🗑 Forget my data",
};

function getSetMyCommandsPayload() {
  return COMMAND_SPECS.filter((spec) => spec.registerMenu !== false).map(
    ({ command, menuDescription }) => ({
      command,
      description: menuDescription.slice(0, 256),
    })
  );
}

function buildHelpText(_chatId) {
  const lines = [
    `👋 ${DISPLAY_NAME}`,
    "",
    "Use the keypad below or tap the buttons under this message. You can still type any command.",
    "",
    PRIVACY_NOTICE,
    ...COMMAND_SPECS.filter((s) => s.command !== "start").map((s) => s.helpLine),
    ...EXTRA_HELP_LINES,
  ];
  return lines.join("\n");
}

/** Shown on /start when this chat has no watched wallets yet. */
function buildOnboardingText() {
  const lines = [
    `👋 Welcome to ${DISPLAY_NAME}`,
    "",
    "Get started:",
    "1. Tap Add wallet below (or /watch) and paste your 0x address. Add an optional nickname after a space.",
    "2. Optional: Currency — fiat for price estimates in alerts (USD by default).",
    "3. Optional: Cross-chain — export/import alerts between C-chain and P-chain; new watches have this on by default.",
    "4. If cross-chain status says P-chain is not linked, use /setpaddress once to link your P-address manually.",
    "5. Alerts usually arrive within one poll after the transaction block. If something feels late, tap Status (lag & RPC) or Health (quick OK check).",
    "6. To remove everything stored for this chat, tap Forget my data — you will be asked to confirm.",
    "",
    "Use the keypad or quick-action buttons below. Full command list anytime: /help or tap ❓ Help.",
    "",
    PRIVACY_NOTICE,
  ];
  return lines.join("\n");
}

module.exports = {
  COMMAND_SPECS,
  REPLY_LABELS,
  getSetMyCommandsPayload,
  buildHelpText,
  buildOnboardingText,
};