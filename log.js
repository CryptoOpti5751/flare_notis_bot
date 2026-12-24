const SECRET_ENV_KEYS = [
  "TELEGRAM_BOT_TOKEN",
  "FLARE_RPC_URL",
  "FLARE_RPC_FALLBACK_URL",
  "HEARTBEAT_URL",
];

const PII_FIELD_NAMES = new Set([
  "chatId",
  "watchChatId",
  "watchChatIds",
  "watch",
  "address",
  "watchAddress",
]);

function redact(input) {
  let text = input == null ? "" : String(input);
  for (const key of SECRET_ENV_KEYS) {
    const secret = process.env[key];
    if (secret && secret.length >= 6 && text.includes(secret)) {
      text = text.split(secret).join("[redacted]");
    }
  }
  return text;
}

function redactEthereumAddress(value) {
  const s = String(value ?? "").toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(s)) {
    return "[address]";
  }
  return `${s.slice(0, 6)}…${s.slice(-4)}`;
}

function redactChatId(value) {
  const s = String(value ?? "");
  if (!s) {
    return "[chat]";
  }
  if (s.length <= 4) {
    return "chat:*";
  }
  return `chat:…${s.slice(-4)}`;
}

function sanitizeField(key, value) {
  if (PII_FIELD_NAMES.has(key)) {
    if (key === "watchChatIds" && Array.isArray(value)) {
      return value.map((id) => redactChatId(id));
    }
    if (key === "watch" || key === "address" || key === "watchAddress") {
      return redactEthereumAddress(value);
    }
    return redactChatId(value);
  }
  if (value instanceof Error) {
    return redact(value.message);
  }
  if (typeof value === "string") {
    return redact(value);
  }
  return value;
}

function sanitize(value) {
  if (value instanceof Error) {
    return redact(value.message);
  }
  if (typeof value === "string") {
    return redact(value);
  }
  return value;
}

function log(level, msg, fields) {
  const entry = {
    ts: new Date().toISOString(),
    level,
    msg: redact(msg),
  };
  if (fields && typeof fields === "object") {
    for (const [key, value] of Object.entries(fields)) {
      entry[key] = sanitizeField(key, value);
    }
  }
  const line = JSON.stringify(entry);
  if (level === "error") {
    console.error(line);
  } else {
    console.log(line);
  }
}

function info(msg, fields) {
  log("info", msg, fields);
}

function warn(msg, fields) {
  log("warn", msg, fields);
}

function error(msg, fields) {
  log("error", msg, fields);
}

function debug(msg, fields) {
  const level = String(process.env.LOG_LEVEL || "").toLowerCase();
  if (level === "debug") {
    log("debug", msg, fields);
  }
}

module.exports = {
  log,
  info,
  warn,
  error,
  debug,
  redact,
  redactEthereumAddress,
  redactChatId,
};