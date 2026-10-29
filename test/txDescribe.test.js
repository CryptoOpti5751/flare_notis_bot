const assert = require("assert");
const { describeTransaction, getSelector } = require("../txDescribe");

const WATCH = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

function fakeTx(overrides = {}) {
  return {
    hash: "0xabc",
    from: WATCH,
    to: "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    data: "0x",
    value: 0n,
    ...overrides,
  };
}

function fakeReceipt(logs = []) {
  return { logs };
}

function transfer({ symbol, amount, from, to, contract }) {
  return { symbol, amount, from: from.toLowerCase(), to: to.toLowerCase(), contract };
}

console.log("txDescribe tests");

{
  const tx = fakeTx({
    data: "0x38ed1739" + "0".repeat(64),
  });
  const tokens = [
    transfer({
      symbol: "USDC",
      amount: "100",
      from: WATCH,
      to: "0xpair",
      contract: "0xusdc",
    }),
    transfer({
      symbol: "WFLR",
      amount: "50",
      from: "0xpair",
      to: WATCH,
      contract: "0xwflr",
    }),
  ];
  const result = describeTransaction({
    tx,
    receipt: fakeReceipt(),
    watchAddress: WATCH,
    tokenTransfers: tokens,
  });
  assert.strictEqual(result.category, "swap");
  assert.strictEqual(result.summary, "Token swap");
  assert.ok(result.detail.includes("USDC"));
}

{
  const tx = fakeTx({
    to: "0x8a1e35f5c98c4e85b36b7b253222ee17773b2781",
    data: "0x414bf389" + "0".repeat(64),
  });
  const tokens = [
    transfer({
      symbol: "USDT0",
      amount: "10",
      from: WATCH,
      to: "0xpool",
      contract: "0xusdt",
    }),
    transfer({
      symbol: "FXRP",
      amount: "5",
      from: "0xpool",
      to: WATCH,
      contract: "0xfxrp",
    }),
  ];
  const result = describeTransaction({
    tx,
    receipt: fakeReceipt(),
    watchAddress: WATCH,
    tokenTransfers: tokens,
  });
  assert.strictEqual(result.category, "swap");
  assert.strictEqual(result.protocol, "SparkDEX");
  assert.ok(result.summary.includes("SparkDEX"));
}

{
  const tx = fakeTx();
  const tokens = [
    transfer({
      symbol: "TOKEN",
      amount: "1",
      from: "0x0000000000000000000000000000000000000000",
      to: WATCH,
      contract: "0xnft",
    }),
  ];
  const erc721Topic = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
  const receipt = fakeReceipt([
    {
      topics: [
        erc721Topic,
        "0x0000000000000000000000000000000000000000000000000000000000000000",
        "0x000000000000000000000000aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "0x0000000000000000000000000000000000000000000000000000000000000001",
      ],
      data: "0x",
      address: "0xnftcollection",
    },
  ]);
  const result = describeTransaction({
    tx,
    receipt,
    watchAddress: WATCH,
    tokenTransfers: tokens,
  });
  assert.strictEqual(result.category, "nft_mint");
}

{
  const tx = fakeTx({ data: "0xe8e33700" + "0".repeat(8) });
  const result = describeTransaction({
    tx,
    receipt: fakeReceipt(),
    watchAddress: WATCH,
    tokenTransfers: [
      transfer({ symbol: "A", amount: "1", from: WATCH, to: "0xpair", contract: "0xa" }),
      transfer({ symbol: "B", amount: "2", from: WATCH, to: "0xpair", contract: "0xb" }),
    ],
  });
  assert.strictEqual(result.category, "add_liquidity");
}

{
  const hub = "0x1d1de0750b8cd27a42547d44f56b6fbe0dd68edb";
  const bullnamix = "0x323fd098921acc708415e86f39473d59aac8bfd8";
  const erc721Topic =
    "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
  const tx = fakeTx({ to: hub });
  const receipt = fakeReceipt([
    {
      topics: [
        erc721Topic,
        "0x0000000000000000000000000000000000000000000000000000000000000000",
        "0x000000000000000000000000aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "0x0000000000000000000000000000000000000000000000000000000000000042",
      ],
      data: "0x",
      address: bullnamix,
    },
  ]);
  const result = describeTransaction({
    tx,
    receipt,
    watchAddress: WATCH,
    tokenTransfers: [],
  });
  assert.strictEqual(result.category, "nft_mint");
  assert.strictEqual(result.protocol, "Digital Dynamix");
  assert.ok(result.detail.includes("Bullnamix"));
}

assert.strictEqual(getSelector(fakeTx({ data: "0x414bf389" + "00" })), "0x414bf389");

console.log("All txDescribe tests passed.");
