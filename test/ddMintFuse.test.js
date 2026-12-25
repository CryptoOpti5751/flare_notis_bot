const assert = require("assert");
const {
  describeDigitalDynamixNft,
  parseDdTraitFuses,
  DD_FUSE_SELECTOR,
  DD_BASE_MINT_SELECTOR,
} = require("../digitalDynamixNft");
const { describeTransaction } = require("../txDescribe");

const WATCH = "0x77e45b1034b32f05f60f0df9d7182633f1f621ee";
const BORG_TRAITS = "0xae4576c9d96e5082e6dfc0e14d7eb70a4dfeeb7d";
const BORG_BASE_MINT = "0x54ac16df7ef5ba1869ca0764aff66da08eebf03c";
const BORG_PROTOCOL = "0x10e6aad5b104c2a94d6c1d44243c29396f2f375c";
const FUSE_HUB = "0xeb04cb070ff077095da6348773e42129f54201e9";
const erc721Topic =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const erc1155BatchTopic =
  "0x4a39dc06d4c0dbc64b70af90fd698a233a518aa5d07e595d983b8c0526c8f7fb";

console.log("ddMintFuse tests");

{
  const borgTraitBurnLog = {
    address: BORG_TRAITS,
    topics: [
      erc1155BatchTopic,
      `0x000000000000000000000000${FUSE_HUB.slice(2)}`,
      `0x000000000000000000000000${WATCH.slice(2)}`,
      "0x0000000000000000000000000000000000000000000000000000000000000000",
    ],
    data: "0x000000000000000000000000000000000000000000000000000000000000004000000000000000000000000000000000000000000000000000000000000001000000000000000000000000000000000000000000000000000000000000000005000000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000000000310000000000000000000000000000000000000000000000000000000000000053000000000000000000000000000000000000000000000000000000000000006d0000000000000000000000000000000000000000000000000000000000000074000000000000000000000000000000000000000000000000000000000000000500000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000001000000000000000000000000000000000000000000000000000000000000000100000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000001",
  };
  const receipt = { logs: [borgTraitBurnLog] };
  const parsed = parseDdTraitFuses(receipt, WATCH);
  assert.strictEqual(parsed.fusedTraitCount, 5);
  assert.ok(parsed.traitContract.name.includes("Borg traits"));

  const fuse = describeDigitalDynamixNft({
    tx: { to: FUSE_HUB, data: DD_FUSE_SELECTOR + "00" },
    receipt,
    watchAddress: WATCH,
    selectors: [DD_FUSE_SELECTOR],
    flags: { nftMintToWatch: false },
    nftCollection: null,
    flareTarget: null,
  });
  assert.strictEqual(fuse.category, "nft_fuse");
  assert.ok(fuse.detail.includes("fused 5 traits"));
}

{
  const receipt = {
    logs: [
      {
        address: BORG_PROTOCOL,
        topics: [
          erc721Topic,
          "0x0000000000000000000000000000000000000000000000000000000000000000",
          `0x000000000000000000000000${WATCH.slice(2)}`,
          "0x0000000000000000000000000000000000000000000000000000000000000038",
        ],
        data: "0x",
      },
    ],
  };
  const mint = describeDigitalDynamixNft({
    tx: { to: BORG_BASE_MINT, data: DD_BASE_MINT_SELECTOR + "00" },
    receipt,
    watchAddress: WATCH,
    selectors: [DD_BASE_MINT_SELECTOR],
    flags: { nftMintToWatch: true, nftTransferCount: 1 },
    nftCollection: {
      name: "Borg protocol",
      protocol: "Digital Dynamix",
    },
    flareTarget: null,
  });
  assert.strictEqual(mint.category, "nft_mint");
  assert.ok(mint.detail.includes("Borg protocol"));
}

if (process.env.FLARE_RPC_URL) {
  const { getProvider } = require("../chain");
  const provider = getProvider();
  (async () => {
    const cases = [
      {
        hash: "0x07634958cb0d9d64b453f241935363823e0675951b2af00e9689bfc76f97aca2",
        category: "nft_mint",
      },
      {
        hash: "0x04c74b3559221405ba32f44cf2b7e09cb29e16e2074d5e06acffd4e77110e9bf",
        category: "nft_fuse",
      },
    ];
    for (const { hash, category } of cases) {
      const tx = await provider.getTransaction(hash);
      const receipt = await provider.getTransactionReceipt(hash);
      const result = describeTransaction({
        tx,
        receipt,
        watchAddress: WATCH,
        tokenTransfers: [],
      });
      assert.strictEqual(
        result.category,
        category,
        `on-chain ${hash} expected ${category}`
      );
    }
    console.log("on-chain dd mint/fuse fixtures ok");
    console.log("All ddMintFuse tests passed.");
  })().catch((err) => {
    console.error(err);
    process.exit(1);
  });
} else {
  console.log("All ddMintFuse tests passed (unit only; set FLARE_RPC_URL for on-chain).");
}