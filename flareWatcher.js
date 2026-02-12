require('dotenv').config();
const { ethers } = require("ethers");
const { getAllWatches } = require("./db");
const bot = require("./index");
const getPrice = require("./price");

const ERC20_ABI = [
  "event Transfer(address indexed from, address indexed to, uint256 value)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)"
];
const iface = new ethers.Interface(ERC20_ABI);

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
                    const receipt = await provider.getTransactionReceipt(tx.hash);

                    // Scan logs for ERC-20 transfers
                    for (const log of receipt.logs) {
                        try {
                            const parsed = iface.parseLog(log);

                            if (parsed.name === "Transfer") {
                                const from = parsed.args.from.toLowerCase();
                                const to = parsed.args.to.toLowerCase();

                                if (from === watch.address || to === watch.address) {
                                    const tokenContract = new ethers.Contract(
                                        log.address, 
                                        ERC20_ABI, 
                                        provider);

                                    const symbol = await tokenContract.symbol();
                                    const decimals = await tokenContract.decimals();

                                    const amount = ethers.formatUnits(parsed.args.value, decimals);

                                    bot.sendMessage(watch.chatId,
                            `🪙 Token Transfer Detected!

                            📅 Date: ${new Date().toLocaleDateString()}
                            ⏰ Time: ${new Date().toLocaleTimeString()}
                            🔹 Token: ${symbol}
                            💰 Amount: ${amount}
                            📤 From: ${from}
                            📥 To: ${to}
                            🔗 Tx: ${tx.hash}`
                                                );
                                            }
                                        }
                                        } catch (err) {
                                            // Ignore non-ERC20 logs
                                        }
                                    }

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
