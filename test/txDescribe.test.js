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

{
  // Bare multicall must not be treated as a swap just because the label
  // mentions "swap" generically.
  const tx = fakeTx({ data: "0xac9650d8" + "0".repeat(128) });
  const result = describeTransaction({
    tx,
    receipt: fakeReceipt(),
    watchAddress: WATCH,
    tokenTransfers: [
      transfer({
        symbol: "WFLR",
        amount: "8.34",
        from: "0xcccccccccccccccccccccccccccccccccccccccc",
        to: WATCH,
        contract: "0x1d80c49bbbcd1c0911346656b529df9e5c2f783d",
      }),
    ],
  });
  assert.notStrictEqual(result.category, "swap");
}

{
  // BlazeSwap claimFtsoRewards via multicall on the wFLR/DYNMX LP.
  const { ethers } = require("ethers");
  const blazeRewardIface = new ethers.Interface([
    "event FtsoRewardsClaimed(address indexed beneficiary, address to, uint256 epoch, uint256 amount, address executor)",
  ]);
  const multicallIface = new ethers.Interface([
    "function multicall(bytes[] data) payable returns (bytes[] results)",
  ]);
  const claimIface = new ethers.Interface([
    "function claimFtsoRewards(uint256[] epochs, address to, bool wrapped)",
  ]);
  const inner = claimIface.encodeFunctionData("claimFtsoRewards", [
    [445n, 446n, 447n],
    WATCH,
    true,
  ]);
  const data = multicallIface.encodeFunctionData("multicall", [[inner]]);
  const pool = "0xf9a244caaf6dfec07b5f51d5b7357c6db2064d5b";
  const claimed = blazeRewardIface.encodeEventLog(
    blazeRewardIface.getEvent("FtsoRewardsClaimed"),
    [WATCH, WATCH, 445n, 1000n, WATCH]
  );
  const claimed2 = blazeRewardIface.encodeEventLog(
    blazeRewardIface.getEvent("FtsoRewardsClaimed"),
    [WATCH, WATCH, 447n, 2000n, WATCH]
  );

  const result = describeTransaction({
    tx: fakeTx({ to: pool, data }),
    receipt: fakeReceipt([
      { address: pool, topics: claimed.topics, data: claimed.data },
      { address: pool, topics: claimed2.topics, data: claimed2.data },
    ]),
    watchAddress: WATCH,
    tokenTransfers: [
      transfer({
        symbol: "WFLR",
        amount: "8.343986919731935941",
        from: "0xc5dadcca1efbf36f4e4f4efdbd029d2ba38f60ae",
        to: WATCH,
        contract: "0x1d80c49bbbcd1c0911346656b529df9e5c2f783d",
      }),
    ],
  });

  assert.strictEqual(result.category, "ftso_reward_claim");
  assert.strictEqual(result.protocol, "BlazeSwap");
  assert.ok(result.summary.includes("Claim wFLR delegation rewards"));
  assert.ok(result.summary.includes("BlazeSwap"));
  assert.ok(result.detail.includes("wFLR/DYNMX"));
  assert.ok(result.detail.includes("epochs 445–447"));
  assert.strictEqual(result.poolAddress, pool);
  assert.deepStrictEqual(result.claimedRewardEpochs, [445, 447]);
}

{
  // Direct claimFtsoRewards selector (no event) still classifies as claim.
  const { ethers } = require("ethers");
  const claimIface = new ethers.Interface([
    "function claimFtsoRewards(uint256[] epochs, address to, bool wrapped)",
  ]);
  const data = claimIface.encodeFunctionData("claimFtsoRewards", [
    [450n],
    WATCH,
    true,
  ]);
  const pool = "0xf9a244caaf6dfec07b5f51d5b7357c6db2064d5b";
  const result = describeTransaction({
    tx: fakeTx({ to: pool, data }),
    receipt: fakeReceipt(),
    watchAddress: WATCH,
    tokenTransfers: [
      transfer({
        symbol: "WFLR",
        amount: "1.5",
        from: "0xc5dadcca1efbf36f4e4f4efdbd029d2ba38f60ae",
        to: WATCH,
        contract: "0x1d80c49bbbcd1c0911346656b529df9e5c2f783d",
      }),
    ],
  });
  assert.strictEqual(result.category, "ftso_reward_claim");
  assert.ok(result.summary.includes("Claim wFLR delegation rewards"));
}

{
  // RNat claimRewards with RewardsClaimed event → rFLR rewards claim.
  const { ethers } = require("ethers");
  const { formatRnatMonth } = require("../txDescribe");
  const rnat = "0x26d460c3cf931fb2014fa436a49e3af08619810e";
  const claimIface = new ethers.Interface([
    "function claimRewards(uint256[] _projectIds, uint256 _month) returns (uint128)",
  ]);
  const eventIface = new ethers.Interface([
    "event RewardsClaimed(uint256 indexed projectId, uint256 indexed month, address indexed owner, uint128 amount)",
  ]);
  const data = claimIface.encodeFunctionData("claimRewards", [[3n], 30n]);
  const claimed = eventIface.encodeEventLog(eventIface.getEvent("RewardsClaimed"), [
    3n,
    29n,
    WATCH,
    46649578872497300000n,
  ]);

  const result = describeTransaction({
    tx: fakeTx({ to: rnat, data, from: WATCH }),
    receipt: fakeReceipt([
      { address: rnat, topics: claimed.topics, data: claimed.data },
    ]),
    watchAddress: WATCH,
    tokenTransfers: [
      transfer({
        symbol: "rFLR",
        amount: "46.6495788724973",
        from: "0x0000000000000000000000000000000000000000",
        to: WATCH,
        contract: rnat,
      }),
    ],
  });

  assert.strictEqual(result.category, "rflr_reward_claim");
  assert.strictEqual(result.summary, "rFLR rewards claim");
  assert.ok(result.detail.includes("Project: Enosys (ID 3)"));
  assert.ok(result.detail.includes(`Month: ${formatRnatMonth(29)}`));
  assert.strictEqual(formatRnatMonth(29), "October 2026");
}

{
  // rFLR mint from zero without decoded event still classifies as claim.
  const rnat = "0x26d460c3cf931fb2014fa436a49e3af08619810e";
  const result = describeTransaction({
    tx: fakeTx({ to: rnat, from: WATCH }),
    receipt: fakeReceipt(),
    watchAddress: WATCH,
    tokenTransfers: [
      transfer({
        symbol: "rFLR",
        amount: "1.0",
        from: "0x0000000000000000000000000000000000000000",
        to: WATCH,
        contract: rnat,
      }),
    ],
  });
  assert.strictEqual(result.category, "rflr_reward_claim");
  assert.strictEqual(result.summary, "rFLR rewards claim");
}

{
  // claimRewards calldata alone (no event) still surfaces project + month.
  const { ethers } = require("ethers");
  const { formatRnatMonth } = require("../txDescribe");
  const rnat = "0x26d460c3cf931fb2014fa436a49e3af08619810e";
  const claimIface = new ethers.Interface([
    "function claimRewards(uint256[] _projectIds, uint256 _month) returns (uint128)",
  ]);
  const data = claimIface.encodeFunctionData("claimRewards", [[0n, 1n], 28n]);
  const result = describeTransaction({
    tx: fakeTx({ to: rnat, data, from: WATCH }),
    receipt: fakeReceipt(),
    watchAddress: WATCH,
    tokenTransfers: [
      transfer({
        symbol: "rFLR",
        amount: "2",
        from: "0x0000000000000000000000000000000000000000",
        to: WATCH,
        contract: rnat,
      }),
    ],
  });
  assert.strictEqual(result.category, "rflr_reward_claim");
  assert.ok(result.detail.includes("SparkDEX (ID 0)"));
  assert.ok(result.detail.includes("BlazeSwap (ID 1)"));
  assert.ok(result.detail.includes(`Month: ${formatRnatMonth(28)}`));
}

console.log("All txDescribe tests passed.");
