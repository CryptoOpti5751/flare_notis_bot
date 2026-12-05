require("dotenv").config();
const { getAllWatches, claimNotification } = require("./db");
const bot = require("./bot");
const getPrice = require("./price");
const { getTokenPriceInfo, RFLR_PRICE_NOTE } = getPrice;
const { describeTransaction } = require("./txDescribe");
const { enrichFtsoClaimActivity } = require("./ftsoProviders");
const { getProvider } = require("./chain");
const { collectTokenTransfers } = require("./txParse");

const provider = getProvider();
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
          const tokenTransfers = await collectTokenTransfers(
            provider,
            tx,
            receipt,
            watch.address
          );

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

          let activity = describeTransaction({
            tx,
            receipt,
            watchAddress: watch.address,
            tokenTransfers,
          });
          activity = await enrichFtsoClaimActivity(activity, { provider });

          let message = `🚨 Flare Transaction Alert\n\n`;
          message += `📋 Activity: ${activity.summary}`;
          if (activity.detail) {
            for (const line of String(activity.detail).split("\n")) {
              if (line) message += `\n   ${line}`;
            }
          }
          message += `\n\n`;
          message += `📅 Date: ${new Date().toLocaleDateString()}\n`;
          message += `⏰ Time: ${new Date().toLocaleTimeString()}\n`;
          message += `🔗 Tx: ${tx.hash}\n\n`;

          let usedRflrWflrEstimate = false;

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
            let estimatedFromWflr = false;

            if (t.symbol === "FLR") {
              const price = await getPrice(null, true);
              if (price) {
                const value = (parseFloat(t.amount) * price).toFixed(2);
                usdValue = ` (~$${value} USD)`;
              }
            } else {
              const info = await getTokenPriceInfo(t.contract);
              if (info.price) {
                const value = (parseFloat(t.amount) * info.price).toFixed(2);
                usdValue = ` (~$${value} USD)`;
                estimatedFromWflr = info.estimatedFromWflr;
              }
            }

            if (estimatedFromWflr) {
              usedRflrWflrEstimate = true;
            }

            message += `🪙 ${direction} ${t.amount} ${t.symbol}${usdValue}\n`;
            message += `📤 Send Address: ${sendDisplay}\n`;
            message += `📥 Receive Address: ${receiveDisplay}\n\n`;
          }

          if (usedRflrWflrEstimate) {
            message += `ℹ️ ${RFLR_PRICE_NOTE}\n`;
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
