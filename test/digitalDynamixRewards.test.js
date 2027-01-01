const assert = require("node:assert/strict");
const {
  describeDigitalDynamixNftReward,
  parseRewardClaimsFromReceipt,
  parseAmountsFromHubData,
  DD_NFT_REWARDS_CONTRACT,
  DD_REWARD_CLAIMED_TOPIC,
  SUMMARY,
} = require("../digitalDynamixRewards");

const WATCH = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const BULLNAMIX = "0x323fd098921acc708415e86f39473d59aac8bfd8";
const AZZERPARDI = "0xfda9dccded9970e4a0518cc4acce76d5346bcbbd";
const DYNMX = "0x79bc03d5cfa057fa805f3eed30b8b3b2ae8a3f81";
const WFLR = "0x1d80c49bbbcd1c0911346656b529df9e5c2f783d";
const TRANSFER_TOPIC =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

console.log("digitalDynamixRewards tests");

const BULLNAMIX_HUB_DATA =
  "0x0000000000000000000000000000000000000000000000000000000000000002" +
  "00000000000000000000000000000000000000000000001043561a8829300000" +
  "00000000000000000000000000000000000000000000000051e0897978d5aaaa";

function pad32(addr) {
  return `0x000000000000000000000000${addr.slice(2).toLowerCase()}`;
}

function erc20TransferLog({ logIndex, token, from, to, amountHex }) {
  return {
    address: token,
    topics: [TRANSFER_TOPIC, pad32(from), pad32(to)],
    data: amountHex,
    logIndex,
    index: logIndex,
  };
}

function hubClaimLog({ logIndex, collectionAddress, tokenIdHex, data }) {
  return {
    address: DD_NFT_REWARDS_CONTRACT,
    topics: [
      DD_REWARD_CLAIMED_TOPIC,
      pad32(WATCH),
      tokenIdHex,
      pad32(collectionAddress),
    ],
    data: data ?? BULLNAMIX_HUB_DATA,
    logIndex,
    index: logIndex,
  };
}

{
  const amounts = parseAmountsFromHubData(BULLNAMIX_HUB_DATA);
  assert.strictEqual(amounts.length, 2);
  assert.strictEqual(amounts[0], 300000000000000000000n);
}

{
  const receipt = {
    logs: [
      erc20TransferLog({
        logIndex: 0,
        token: DYNMX,
        from: DD_NFT_REWARDS_CONTRACT,
        to: WATCH,
        amountHex:
          "0x00000000000000000000000000000000000000000000001043561a8829300000",
      }),
      erc20TransferLog({
        logIndex: 1,
        token: WFLR,
        from: DD_NFT_REWARDS_CONTRACT,
        to: WATCH,
        amountHex:
          "0x00000000000000000000000000000000000000000000000051e0897978d5aaaa",
      }),
      hubClaimLog({
        logIndex: 2,
        collectionAddress: BULLNAMIX,
        tokenIdHex:
          "0x0000000000000000000000000000000000000000000000000000000000031774",
      }),
    ],
  };

  const claims = parseRewardClaimsFromReceipt(receipt, WATCH);
  assert.strictEqual(claims.length, 1);
  assert.strictEqual(claims[0].rewardPeriodId, 202612n);
  assert.match(claims[0].payoutText, /300/);
  assert.match(claims[0].payoutText, /DYNMX/);
  assert.match(claims[0].payoutText, /WFLR/);

  const tx = {
    hash: "0xabc0000000000000000000000000000000000000000000000000000000000001",
    from: WATCH,
    to: DD_NFT_REWARDS_CONTRACT,
    data: `0xddd5e1b20000000000000000000000000000000000000000000000000000000000031774000000000000000000000000${BULLNAMIX.slice(2)}`,
    value: 0n,
  };

  const result = describeDigitalDynamixNftReward({
    tx,
    receipt,
    watchAddress: WATCH,
    tokenTransfers: [],
  });
  assert.strictEqual(result.summary, SUMMARY);
  assert.match(result.detail, /^Bullnamix \(reward period 202612\)$/);
  assert.doesNotMatch(result.detail, /Received/);
}

{
  const receipt = {
    logs: [
      erc20TransferLog({
        logIndex: 0,
        token: DYNMX,
        from: DD_NFT_REWARDS_CONTRACT,
        to: WATCH,
        amountHex:
          "0x00000000000000000000000000000000000000000000001d7ad54fcdd38debe4",
      }),
      erc20TransferLog({
        logIndex: 1,
        token: WFLR,
        from: DD_NFT_REWARDS_CONTRACT,
        to: WATCH,
        amountHex:
          "0x0000000000000000000000000000000000000000000000000573535b70ebb8d8",
      }),
      hubClaimLog({
        logIndex: 2,
        collectionAddress: AZZERPARDI,
        tokenIdHex:
          "0x0000000000000000000000000000000000000000000000000000000000031774",
      }),
    ],
  };
  receipt.logs[2].data =
    "0x0000000000000000000000000000000000000000000000000000000000000002" +
    "00000000000000000000000000000000000000001d7ad54fcdd38debe4" +
    "0000000000000000000000000000000000000000000000000573535b70ebb8d8";

  const result = describeDigitalDynamixNftReward({
    tx: { from: WATCH, to: DD_NFT_REWARDS_CONTRACT, data: "0xddd5e1b2" },
    receipt,
    watchAddress: WATCH,
    tokenTransfers: [],
  });
  assert.match(result.detail, /Azzerpardi/i);
  assert.match(result.detail, /reward period 202612/);
}

{
  const receipt = {
    logs: [
      erc20TransferLog({
        logIndex: 0,
        token: DYNMX,
        from: DD_NFT_REWARDS_CONTRACT,
        to: WATCH,
        amountHex:
          "0x0000000000000000000000000000000000000000000000000000000000000064",
      }),
      erc20TransferLog({
        logIndex: 1,
        token: WFLR,
        from: DD_NFT_REWARDS_CONTRACT,
        to: WATCH,
        amountHex:
          "0x0000000000000000000000000000000000000000000000000000000000000001",
      }),
      hubClaimLog({
        logIndex: 2,
        collectionAddress: BULLNAMIX,
        tokenIdHex:
          "0x0000000000000000000000000000000000000000000000000000000000000001",
      }),
      erc20TransferLog({
        logIndex: 3,
        token: DYNMX,
        from: DD_NFT_REWARDS_CONTRACT,
        to: WATCH,
        amountHex:
          "0x00000000000000000000000000000000000000000000000000000000000000c8",
      }),
      erc20TransferLog({
        logIndex: 4,
        token: WFLR,
        from: DD_NFT_REWARDS_CONTRACT,
        to: WATCH,
        amountHex:
          "0x0000000000000000000000000000000000000000000000000000000000000002",
      }),
      {
        ...hubClaimLog({
          logIndex: 5,
          collectionAddress: BULLNAMIX,
          tokenIdHex:
            "0x0000000000000000000000000000000000000000000000000000000000000002",
        }),
        data: "0x00000000000000000000000000000000000000000000000000000000000000020000000000000000000000000000000000000000000000000000000000000000c800000000000000000000000000000000000000000000000000000000000000002",
      },
    ],
  };
  receipt.logs[2].data =
    "0x00000000000000000000000000000000000000000000000000000000000000020000000000000000000000000000000000000000000000000000000000000000640000000000000000000000000000000000000000000000000000000000000001";

  const claims = parseRewardClaimsFromReceipt(receipt, WATCH);
  assert.strictEqual(claims.length, 2);
  assert.strictEqual(claims[0].rewardPeriodId, 1n);
  assert.strictEqual(claims[1].rewardPeriodId, 2n);

  const detail = describeDigitalDynamixNftReward({
    tx: { from: WATCH, to: DD_NFT_REWARDS_CONTRACT, data: "0xddd5e1b2" },
    receipt,
    watchAddress: WATCH,
    tokenTransfers: [],
  }).detail;
  assert.match(detail, /reward period 1/);
  assert.match(detail, /reward period 2/);
  assert.ok(detail.includes("\n"));
}

{
  const BLOCK_BONEZ_REWARDS = "0xa1167e01d75ab68f07ebce19ba49b9398bbe7488";
  const DYNMX_AMOUNT = "37.14170022014120975";
  const period = 202701;
  const calldata =
    "0x379607f5" +
    period.toString(16).padStart(64, "0");
  const tx = {
    from: WATCH,
    to: BLOCK_BONEZ_REWARDS,
    data: calldata,
    value: 0n,
  };
  const tokenTransfers = [
    {
      symbol: "DYNMX",
      amount: DYNMX_AMOUNT,
      from: BLOCK_BONEZ_REWARDS,
      to: WATCH,
      contract: DYNMX,
    },
  ];
  const result = describeDigitalDynamixNftReward({
    tx,
    receipt: { logs: [] },
    watchAddress: WATCH,
    tokenTransfers,
  });
  assert.strictEqual(result?.summary, SUMMARY);
  assert.match(result.detail, /Block Bonez/i);
  assert.match(result.detail, /reward period 202701/);
}

console.log("All digitalDynamixRewards tests passed.");