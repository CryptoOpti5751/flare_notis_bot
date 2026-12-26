const assert = require("assert");
const { ethers } = require("ethers");
const {
  clearFtsoProviderCache,
  resolveProviderNames,
  enrichFtsoClaimActivity,
  shortAddress,
} = require("../ftsoProviders");

console.log("ftsoProviders tests");

class StubProvider {
  constructor(providerAddr) {
    this.providerAddr = providerAddr;
  }

  async getNetwork() {
    return { chainId: 14n, name: "flare" };
  }

  async call(tx) {
    const currentSel = ethers.id("currentProviders()").slice(0, 10);
    const atEpochSel = ethers.id("providersAtEpoch(uint256)").slice(0, 10);
    const delegatesSel = ethers.id("delegatesOf(address)").slice(0, 10);
    const data = tx.data.toLowerCase();
    const coder = ethers.AbiCoder.defaultAbiCoder();

    if (data.startsWith(currentSel) || data.startsWith(atEpochSel)) {
      return coder.encode(
        ["address[]", "uint256[]"],
        [[this.providerAddr], [10000n]]
      );
    }
    if (data.startsWith(delegatesSel)) {
      return coder.encode(
        ["address[]", "uint256[]", "uint256", "uint256"],
        [[this.providerAddr], [10000n], 1n, 1n]
      );
    }
    throw new Error(`unexpected selector ${data.slice(0, 10)}`);
  }
}

async function run() {
  clearFtsoProviderCache();

  {
    const fakeFetcher = async () => ({
      data: {
        providers: [
          {
            name: "Digital Dynamix",
            address: "0xA1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1",
            listed: true,
          },
          {
            name: "FTSO Paris",
            address: "0xB2B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2",
            listed: true,
          },
        ],
      },
    });

    const names = await resolveProviderNames(
      [
        "0xA1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1",
        "0xa1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1",
        "0xB2B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2",
      ],
      fakeFetcher
    );
    assert.deepStrictEqual(names, ["Digital Dynamix", "FTSO Paris"]);
  }

  {
    clearFtsoProviderCache();
    const unknown = "0x3333333333333333333333333333333333333333";
    const names = await resolveProviderNames([unknown], async () => ({
      data: { providers: [] },
    }));
    assert.deepStrictEqual(names, [shortAddress(unknown)]);
  }

  {
    clearFtsoProviderCache();
    const activity = {
      category: "ftso_reward_claim",
      summary: "Claim wFLR delegation rewards (BlazeSwap)",
      detail: "wFLR/DYNMX LP — Received 8.34 WFLR (epochs 445–455)",
      poolAddress: "0xf9a244caaf6dfec07b5f51d5b7357c6db2064d5b",
      claimedRewardEpochs: [445, 455],
      protocol: "BlazeSwap",
    };

    const enriched = await enrichFtsoClaimActivity(activity, {
      provider: new StubProvider(
        "0xA1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1"
      ),
      fetcher: async () => ({
        data: {
          providers: [
            {
              name: "Digital Dynamix",
              address: "0xA1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1",
            },
          ],
        },
      }),
    });

    assert.ok(enriched.detail.includes("Delegated to Digital Dynamix"));
    assert.deepStrictEqual(enriched.ftsoProviders, ["Digital Dynamix"]);
  }

  {
    const unchanged = await enrichFtsoClaimActivity(
      { category: "swap", summary: "Token swap", detail: "x" },
      { provider: {} }
    );
    assert.strictEqual(unchanged.detail, "x");
  }

  console.log("All ftsoProviders tests passed.");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
