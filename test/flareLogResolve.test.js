const assert = require("assert");
const {
  resolveFlareContext,
  collectRegistryLogMatches,
} = require("../txDescribe");

console.log("flareLogResolve tests");

const BULLNAMIX = "0x323fd098921acc708415e86f39473d59aac8bfd8";
const HUB = "0x1d1de0750b8cd27a42547d44f56b6fbe0dd68edb";
const WATCH = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const erc721Topic =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

const receipt = {
  logs: [
    {
      address: BULLNAMIX,
      topics: [
        erc721Topic,
        "0x0000000000000000000000000000000000000000000000000000000000000000",
        "0x000000000000000000000000aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "0x0000000000000000000000000000000000000000000000000000000000000001",
      ],
      data: "0x",
    },
  ],
};

const tx = { to: HUB };

const matches = collectRegistryLogMatches(receipt, []);
assert.strictEqual(matches.length, 1);
assert.ok(matches[0].name.includes("Bullnamix"));

const ctx = resolveFlareContext({
  tx,
  receipt,
  tokenTransfers: [],
  watchAddress: WATCH,
});
assert.ok(ctx.nftCollection.name.includes("Bullnamix"));
assert.ok(ctx.flareTarget.name.includes("Bullnamix"));

console.log("All flareLogResolve tests passed.");
