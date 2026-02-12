const { ethers } = require("ethers");
const { getAllWatches } = require("./db");
const bot = require("./index");
const getPrice = require("./price");

const provider = new ethers.JsonRpcProvider(process.env.FLARE_RPC_URL);
let lastCheckedBlock = 0;

async function checkTransactions() {
    const blockNumber = await provider.getBlockNumber();
    if (!lastCheckedBlock) lastCheckedBlock = blockNumber - 1;

    const watches = await getAllWatches();

    for (let block = lastCheckedBlock + 1; block <= blockNumber; block++) {
        const blockData = await provider.getBlock(block);

        for (const txHash of blockData.transactions) {
            const tx = await provider.getTransaction(txHash);
            if (!tx) continue;

            console.log("TX DATA:", tx);

            for (const watch of watches) {
                if (
                    tx.from?.toLowerCase() === watch.address ||
                    tx.to?.toLowerCase() === watch.address
                ) {
                    const price = await getPrice();
                    const amountFLR = ethers.formatEther(tx.value);
                    const usd = (amountFLR * price).toFixed(2);

                    bot.sendMessage(watch.chatId,
`🚨 Flare Transaction Alert!

📅 Date: ${new Date().toLocaleDateString()}
⏰ Time: ${new Date().toLocaleTimeString()}
💰 Amount: ${amountFLR} FLR
💵 Est USD: $${usd}
📤 From: ${tx.from}
📥 To: ${tx.to}
🔗 Hash: ${tx.hash}`
                    );
                }
            }
        }
    }

    lastCheckedBlock = blockNumber;
}

setInterval(checkTransactions, 30_000);
