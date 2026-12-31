const { SUPPORTED_CURRENCIES, currencyLabel } = require("./currency");
const { REPLY_LABELS } = require("./commandCatalog");

const REPLY_ACTIONS = {
  [REPLY_LABELS.list]: "list",
  [REPLY_LABELS.status]: "status",
  [REPLY_LABELS.health]: "health",
  [REPLY_LABELS.watch]: "watch",
  [REPLY_LABELS.unwatch]: "unwatch",
  [REPLY_LABELS.currency]: "currency",
  [REPLY_LABELS.crosschain]: "crosschain",
  [REPLY_LABELS.help]: "help",
  [REPLY_LABELS.forget]: "forget",
};

function buildReplyKeyboardMarkup() {
  return {
    keyboard: [
      [
        { text: REPLY_LABELS.list },
        { text: REPLY_LABELS.status },
        { text: REPLY_LABELS.health },
      ],
      [{ text: REPLY_LABELS.watch }, { text: REPLY_LABELS.unwatch }],
      [{ text: REPLY_LABELS.currency }, { text: REPLY_LABELS.crosschain }],
      [{ text: REPLY_LABELS.help }, { text: REPLY_LABELS.forget }],
    ],
    resize_keyboard: true,
    is_persistent: true,
  };
}

function buildInlineMainMenu() {
  return {
    inline_keyboard: [
      [
        { text: "📋 List", callback_data: "m:list" },
        { text: "➕ Add wallet", callback_data: "m:watch" },
        { text: "➖ Remove", callback_data: "m:unw" },
      ],
      [
        { text: "📊 Status", callback_data: "m:status" },
        { text: "✅ Health", callback_data: "m:health" },
        { text: "❓ Help", callback_data: "m:help" },
      ],
      [
        { text: "💱 Currency", callback_data: "m:cur" },
        { text: "🔗 Cross-chain", callback_data: "m:cc" },
        { text: "🗑 Forget data", callback_data: "m:forget" },
      ],
    ],
  };
}

function buildForgetConfirmInline() {
  return {
    inline_keyboard: [
      [
        { text: "Yes, delete everything", callback_data: "f:yes" },
        { text: "Cancel", callback_data: "f:no" },
      ],
    ],
  };
}

function buildCrosschainMenuInline() {
  return {
    inline_keyboard: [
      [
        { text: "All on", callback_data: "cc:on:all" },
        { text: "All off", callback_data: "cc:off:all" },
        { text: "Status", callback_data: "cc:st" },
      ],
      [{ text: "« Main menu", callback_data: "m:menu" }],
    ],
  };
}

function buildCrosschainPerWalletInline(watches) {
  const rows = watches.map((watch, index) => {
    const on =
      watch.cross_chain_alerts == null || Number(watch.cross_chain_alerts) !== 0;
    const short = watch.nickname
      ? watch.nickname.slice(0, 12)
      : `${watch.address.slice(0, 6)}…${watch.address.slice(-4)}`;
    return [
      {
        text: `${on ? "🔔" : "🔕"} ${short}`,
        callback_data: `cc:t:${index}`,
      },
    ];
  });
  rows.push([{ text: "« Main menu", callback_data: "m:menu" }]);
  return { inline_keyboard: rows };
}

/** Compact grid of common fiat codes (full list still via /currency list). */
function buildCurrencyInline(currentCode) {
  const pick = ["usd", "eur", "gbp", "jpy", "aud", "cad", "chf", "inr"];
  const row = [];
  const row2 = [];
  pick.forEach((code, i) => {
    const label =
      code === currentCode ? `✓ ${code.toUpperCase()}` : code.toUpperCase();
    const button = { text: label, callback_data: `c:${code}` };
    if (i < 4) {
      row.push(button);
    } else {
      row2.push(button);
    }
  });
  const extra = SUPPORTED_CURRENCIES.filter((c) => !pick.includes(c))
    .slice(0, 8)
    .map((code) => ({
      text: code === currentCode ? `✓ ${code.toUpperCase()}` : code.toUpperCase(),
      callback_data: `c:${code}`,
    }));
  const rows = [row, row2];
  if (extra.length) {
    rows.push(extra);
  }
  rows.push(
    [{ text: "« Main menu", callback_data: "m:menu" }],
    [{ text: "All codes: /currency list", callback_data: "m:noop" }]
  );
  return { inline_keyboard: rows };
}

function buildUnwatchInline(watches) {
  if (!watches.length) {
    return {
      inline_keyboard: [[{ text: "« Main menu", callback_data: "m:menu" }]],
    };
  }
  const rows = watches.map((watch, index) => {
    const label = watch.nickname
      ? `❌ ${watch.nickname}`
      : `❌ ${watch.address.slice(0, 10)}…${watch.address.slice(-6)}`;
    return [{ text: label.slice(0, 64), callback_data: `uw:${index}` }];
  });
  rows.push([{ text: "« Main menu", callback_data: "m:menu" }]);
  return { inline_keyboard: rows };
}

function parseCallbackData(data) {
  if (!data || typeof data !== "string") {
    return null;
  }
  const parts = data.split(":");
  const kind = parts[0];
  if (kind === "m") {
    return { kind: "menu", action: parts[1] };
  }
  if (kind === "f") {
    return { kind: "forget", confirm: parts[1] === "yes" };
  }
  if (kind === "c") {
    return { kind: "currency", code: parts[1] };
  }
  if (kind === "cc") {
    return {
      kind: "crosschain",
      op: parts[1],
      target: parts[2],
    };
  }
  if (kind === "uw") {
    return { kind: "unwatch", index: Number(parts[1]) };
  }
  return null;
}

function replyActionForText(text) {
  const trimmed = String(text ?? "").trim();
  return REPLY_ACTIONS[trimmed] || null;
}

module.exports = {
  REPLY_ACTIONS,
  buildReplyKeyboardMarkup,
  buildInlineMainMenu,
  buildForgetConfirmInline,
  buildCrosschainMenuInline,
  buildCrosschainPerWalletInline,
  buildCurrencyInline,
  buildUnwatchInline,
  parseCallbackData,
  replyActionForText,
};