const fs = require('fs');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();

const CLOUD_DB_PATH = "/cursor/stores/user/flare_notis_bot/watchers.db";

function resolveDbPath() {
    if (process.env.WATCHERS_DB_PATH) {
        return process.env.WATCHERS_DB_PATH;
    }

    if (fs.existsSync("/cursor/stores/user")) {
        return CLOUD_DB_PATH;
    }

    return path.resolve(process.cwd(), "watchers.db");
}

const dbPath = resolveDbPath();
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

// One-time migration for Cloud Agent runs: carry forward an existing local file.
const localDbPath = path.resolve(process.cwd(), "watchers.db");
if (
    dbPath === CLOUD_DB_PATH &&
    !fs.existsSync(dbPath) &&
    fs.existsSync(localDbPath)
) {
    fs.copyFileSync(localDbPath, dbPath);
}

const db = new sqlite3.Database(dbPath);
console.log(`SQLite database path: ${dbPath}`);

db.serialize(() => {
    db.run(`
        CREATE TABLE IF NOT EXISTS watchers (
            chatId TEXT,
            address TEXT,
            nickname TEXT,
            UNIQUE(chatId, address)
        )
    `);

    db.run(`
        CREATE TABLE IF NOT EXISTS notified_transactions (
            chatId TEXT,
            txHash TEXT,
            notifiedAt INTEGER,
            UNIQUE(chatId, txHash)
        )
    `);
});

function addWatch(chatId, address, nickname = null) {
    db.run(
        "INSERT OR IGNORE INTO watchers (chatId, address, nickname) VALUES (?, ?, ?)",
        [chatId, address, nickname]
    );
}

function removeWatch(chatId, address) {
    db.run("DELETE FROM watchers WHERE chatId=? AND address=?", [chatId, address]);
}

function listWatches(chatId) {
    return new Promise(resolve => {
        db.all(
            "SELECT address, nickname FROM watchers WHERE chatId=?",
            [chatId],
            (err, rows) => {
                resolve(rows);
            }
        );
    });
}

function getAllWatches() {
    return new Promise(resolve => {
        db.all("SELECT * FROM watchers", [], (err, rows) => resolve(rows));
    });
}

/** Returns true when this chat has not been notified for this tx yet. */
function claimNotification(chatId, txHash) {
    return new Promise((resolve, reject) => {
        db.run(
            "INSERT OR IGNORE INTO notified_transactions (chatId, txHash, notifiedAt) VALUES (?, ?, ?)",
            [String(chatId), txHash.toLowerCase(), Date.now()],
            function onInsert(err) {
                if (err) {
                    reject(err);
                    return;
                }
                resolve(this.changes === 1);
            }
        );
    });
}

module.exports = {
    addWatch,
    removeWatch,
    listWatches,
    getAllWatches,
    claimNotification,
};
