require("dotenv").config();
const { ethers } = require("ethers");

let provider;

function getProvider() {
  if (!provider) {
    provider = new ethers.JsonRpcProvider(process.env.FLARE_RPC_URL);
  }
  return provider;
}

module.exports = { getProvider };
