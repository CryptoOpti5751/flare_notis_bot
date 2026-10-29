require("dotenv").config();
const { ethers } = require("ethers");
const { getAllWatches, claimNotification } = require("./db");
const bot = require("./bot");
const getPrice = require("./price");
const { describeTransaction } = require("./txDescribe");

const ERC20_ABI = [
  "event Transfer(address indexed from, address indexed to, uint256 value)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
];
const iface = new ethers.Interface(ERC20_ABI);

const provider = new ethers.JsonRpcProvider(process.env.FLARE_RPC_URL);
const POLL_INTERVAL_MS = 30_000;

let lastCheckedBlock = 0;
let pollInProgress = false;

async function checkTransactions() {
  if (pollInProgress) {
    console.log("Skipping poll: previous block scan still in progress.");
    return;
  }

  pollInProgress = true;

  try {
    const blockNumber = await provider.getBlockNumber();

    if (!lastCheckedBlock) {
      lastCheckedBlock = blockNumber - 1;
    }

    const watches = await getAllWatches();

    for (let block = lastCheckedBlock + 1; block <= blockNumber; block++) {
      const blockData = await provider.getBlock(block);

      for (const txHash of blockData.transactions) {
        const tx = await provider.getTransaction(txHash);
        if (!tx) continue;

        for (const watch of watches) {
          if (
            tx.from?.toLowerCase() !== watch.address &&
            tx.to?.toLowerCase() !== watch.address
          ) {
            continue;
          }

          const receipt = await provider.getTransactionReceipt(tx.hash);
          const tokenTransfers = [];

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
                    provider
                  );

                  const symbol = await tokenContract.symbol();
                  const decimals = await tokenContract.decimals();
                  const amount = ethers.formatUnits(
                    parsed.args.value,
                    decimals
                  );

                  tokenTransfers.push({
                    symbol,
                    amount,
                    from,
                    to,
                    contract: log.address.toLowerCase(),
                  });
                }
              }
            } catch (err) {
              // Ignore non-ERC20 logs
            }
          }

          if (tx.value && tx.value > 0n) {
            const amountFLR = ethers.formatEther(tx.value);

            tokenTransfers.push({
              symbol: "FLR",
              amount: amountFLR,
              from: tx.from.toLowerCase(),
              to: tx.to?.toLowerCase(),
            });
          }

          if (tokenTransfers.length === 0) {
            continue;
          }

          const shouldNotify = await claimNotification(
            watch.chatId,
            tx.hash
          );
          if (!shouldNotify) {
            continue;
          }

          const activity = describeTransaction({
            tx,
            receipt,
            watchAddress: watch.address,
            tokenTransfers,
          });

          let message = `🚨 Flare Transaction Alert\n\n`;
          message += `📋 Activity: ${activity.summary}`;
          if (activity.detail) {
            message += `\n   ${activity.detail}`;
          }
          message += `\n\n`;
          message += `📅 Date: ${new Date().toLocaleDateString()}\n`;
          message += `⏰ Time: ${new Date().toLocaleTimeString()}\n`;
          message += `🔗 Tx: ${tx.hash}\n\n`;

          for (const t of tokenTransfers) {
            const direction =
              t.to === watch.address ? "Received" : "Sent";

            const watchedDisplay = watch.nickname
              ? `${watch.nickname} (${watch.address})`
              : watch.address;

            const sendDisplay =
              t.from === watch.address ? watchedDisplay : t.from;

            const receiveDisplay =
              t.to === watch.address ? watchedDisplay : t.to;

            let usdValue = "";

            const price =
              t.symbol === "FLR"
                ? await getPrice(null, true)
                : await getPrice(t.contract);

            if (price) {
              const value = (parseFloat(t.amount) * price).toFixed(2);
              usdValue = ` (~$${value} USD)`;
            }

            message += `🪙 ${direction} ${t.amount} ${t.symbol}${usdValue}\n`;
            message += `📤 Send Address: ${sendDisplay}\n`;
            message += `📥 Receive Address: ${receiveDisplay}\n\n`;
          }

          await bot.sendMessage(watch.chatId, message);
        }
      }

      lastCheckedBlock = block;
    }
  } catch (err) {
    console.error("Transaction poll failed:", err);
  } finally {
    pollInProgress = false;
  }
}

function schedulePoll() {
  checkTransactions().finally(() => {
    setTimeout(schedulePoll, POLL_INTERVAL_MS);
  });
}

schedulePoll();
