const sqlite3 = require('sqlite3').verbose();
const db = new sqlite3.Database('./watchers.db');

db.serialize(() => {
    db.run(`
        CREATE TABLE IF NOT EXISTS watchers (
            chatId TEXT,
            address TEXT,
            UNIQUE(chatId, address)
        )
    `);
});


function addWatch(chatId, address) {
    db.run("INSERT OR IGNORE INTO watchers VALUES (?, ?)", [chatId, address]);
}

function removeWatch(chatId, address) {
    db.run("DELETE FROM watchers WHERE chatId=? AND address=?", [chatId, address]);
}

function listWatches(chatId) {
    return new Promise(resolve => {
        db.all("SELECT address FROM watchers WHERE chatId=?", [chatId], (err, rows) => {
            resolve(rows.map(r => r.address));
        });
    });
}

function getAllWatches() {
    return new Promise(resolve => {
        db.all("SELECT * FROM watchers", [], (err, rows) => resolve(rows));
    });
}

module.exports = { addWatch, removeWatch, listWatches, getAllWatches };
