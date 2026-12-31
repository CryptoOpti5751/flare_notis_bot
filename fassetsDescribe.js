const { ethers } = require("ethers");

const ASSET_MANAGER_FXRP = "0x2a3fe068cd92178554cabcf7c95adf49b4b0b6a8";
const FXRP_TOKEN = "0xad552a648c74d49e10027ab8a618a3ad4901c5be";

const assetManagerIface = new ethers.Interface([
  "event DirectMintingExecuted(address recipient, uint256 valueUBA, uint256 feeUBA)",
  "event MintingExecuted(address agentVault, uint256 collateralReservationId, uint256 mintedAmountUBA, uint256 agentFeeUBA, uint256 poolFeeUBA, uint256 burnedPoolFeeUBA)",
  "event RedemptionRequested(address redeemer, string underlyingAddressString, uint256 paymentAddress, uint256 valueUBA, uint256 feeUBA, uint256 firstUnderlyingBlock, uint256 lastUnderlyingBlock, uint256 lastUnderlyingTimestamp, uint256 redemptionTicketId)",
  "event RedemptionPerformed(address agentVault, uint256 redemptionTicketId, uint256 redeemedValueUBA, bytes32 paymentReference, address redeemer)",
]);

const REDEEM_SELECTOR = "0x99646d1c";
const EXECUTE_DIRECT_SELECTOR = "0xd1b72531";
const EXECUTE_MINT_SELECTOR = "0x22b386fd";

function normalizeAddress(address) {
  return address ? String(address).toLowerCase() : "";
}

function isAssetManager(address) {
  return normalizeAddress(address) === ASSET_MANAGER_FXRP.toLowerCase();
}

function getSelector(tx) {
  const data = tx?.data || "0x";
  if (data.length < 10) {
    return null;
  }
  return data.slice(0, 10).toLowerCase();
}

/**
 * @returns {{ category: string, summary: string, detail?: string, protocol: string, explorerPath: string }|null}
 */
function watchReceivedFxrp(tokenTransfers, watch) {
  for (const transfer of tokenTransfers || []) {
    const symbol = String(transfer.symbol || "").toUpperCase();
    const contract = normalizeAddress(transfer.contract);
    if (
      transfer.to === watch &&
      (symbol === "FXRP" || contract === FXRP_TOKEN.toLowerCase())
    ) {
      return true;
    }
  }
  return false;
}

function describeFAssetActivity({ tx, receipt, watchAddress, tokenTransfers }) {
  const watch = normalizeAddress(watchAddress);
  if (!watch || !receipt?.logs?.length) {
    return null;
  }

  const receivedFxrp = watchReceivedFxrp(tokenTransfers, watch);

  let mintForWatch = false;
  let redeemForWatch = false;
  let mintDetail;
  let redeemDetail;

  for (const log of receipt.logs) {
    if (!isAssetManager(log.address)) {
      continue;
    }
    try {
      const parsed = assetManagerIface.parseLog(log);
      switch (parsed.name) {
        case "DirectMintingExecuted":
          if (normalizeAddress(parsed.args.recipient) === watch) {
            mintForWatch = true;
            mintDetail = mintDetail || "Core Vault direct mint";
          }
          break;
        case "MintingExecuted":
          if (receivedFxrp) {
            mintForWatch = true;
            mintDetail = mintDetail || "Collateral-reservation mint";
          }
          break;
        case "RedemptionRequested":
          if (normalizeAddress(parsed.args.redeemer) === watch) {
            redeemForWatch = true;
            redeemDetail = redeemDetail || "Redemption requested";
          }
          break;
        case "RedemptionPerformed":
          if (normalizeAddress(parsed.args.redeemer) === watch) {
            redeemForWatch = true;
            redeemDetail = redeemDetail || "Redemption performed";
          }
          break;
        default:
          break;
      }
    } catch {
      /* unrelated log */
    }
  }

  const selector = getSelector(tx);
  const fromWatch = normalizeAddress(tx?.from) === watch;
  if (fromWatch && isAssetManager(tx?.to) && selector === REDEEM_SELECTOR) {
    redeemForWatch = true;
    redeemDetail = redeemDetail || "Redemption requested";
  }
  if (
    fromWatch &&
    isAssetManager(tx?.to) &&
    (selector === EXECUTE_DIRECT_SELECTOR || selector === EXECUTE_MINT_SELECTOR) &&
    receivedFxrp
  ) {
    mintForWatch = true;
    mintDetail = mintDetail || "Mint execution";
  }

  if (redeemForWatch && !mintForWatch) {
    return {
      category: "fasset_redeem",
      summary: "FAsset redeem (FXRP)",
      detail: redeemDetail,
      protocol: "FAssets",
      explorerPath: "redemption",
    };
  }
  if (mintForWatch) {
    return {
      category: "fasset_mint",
      summary: "FAsset mint (FXRP)",
      detail: mintDetail,
      protocol: "FAssets",
      explorerPath: "minting",
    };
  }
  return null;
}

module.exports = {
  ASSET_MANAGER_FXRP,
  describeFAssetActivity,
};