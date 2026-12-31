const TTL_MS = 15 * 60 * 1000;

/** @type {Map<string, { type: string, data?: Record<string, unknown>, expiresAt: number }>} */
const pendingByChat = new Map();

function setPending(chatId, type, data = {}) {
  pendingByChat.set(String(chatId), {
    type,
    data,
    expiresAt: Date.now() + TTL_MS,
  });
}

function getPending(chatId) {
  const entry = pendingByChat.get(String(chatId));
  if (!entry) {
    return null;
  }
  if (Date.now() > entry.expiresAt) {
    pendingByChat.delete(String(chatId));
    return null;
  }
  return entry;
}

function clearPending(chatId) {
  pendingByChat.delete(String(chatId));
}

function clearPendingForTests() {
  pendingByChat.clear();
}

module.exports = {
  setPending,
  getPending,
  clearPending,
  clearPendingForTests,
  PENDING_WATCH: "watch",
  PENDING_SET_P: "setpaddress",
};