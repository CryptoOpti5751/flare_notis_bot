const assert = require("assert");
const flareRouters = require("../flareRouters.json");
const { lookupFlareContract, describeTransaction } = require("../txDescribe");

const REQUIRED_PROTOCOLS = [
  "BlazeSwap",
  "Enosys",
  "cyclo.finance",
  "kinetic.market",
  "spectra.finance",
  "firelight.finance",
  "flamix.trade",
  "Digital Dynamix",
];

console.log("flareRouters tests");

const byProtocol = new Map();
for (const meta of Object.values(flareRouters.contracts)) {
  if (!byProtocol.has(meta.protocol)) {
    byProtocol.set(meta.protocol, 0);
  }
  byProtocol.set(meta.protocol, byProtocol.get(meta.protocol) + 1);
}

for (const name of REQUIRED_PROTOCOLS) {
  assert.ok(byProtocol.has(name), `missing protocol entries: ${name}`);
  assert.ok(byProtocol.get(name) >= 1, `no contracts for ${name}`);
}

const ddCount = byProtocol.get("Digital Dynamix");
assert.ok(ddCount >= 16, `expected Digital Dynamix NFT registry entries, got ${ddCount}`);

assert.ok(
  lookupFlareContract("0xe3A1b355ca63abCBC9589334B5e609583C7BAa06"),
  "BlazeSwap router lookup failed"
);

assert.strictEqual(
  lookupFlareContract("0xf9A244CaaF6DfEc07b5f51D5B7357c6DB2064D5B")?.name,
  "BlazeSwap wFLR/DYNMX LP"
);

assert.strictEqual(
  lookupFlareContract("0x323FD098921AcC708415e86f39473d59aAc8bfd8")?.name,
  "Bullnamix (base)"
);

assert.strictEqual(
  lookupFlareContract("0x26d460c3Cf931Fb2014FA436a49e3Af08619810e")?.name,
  "RNat (rFLR)"
);
assert.ok(
  lookupFlareContract("0x26d460c3Cf931Fb2014FA436a49e3Af08619810e")?.roles.includes(
    "rflr_reward_claim"
  )
);

{
  const tx = {
    to: "0x4C18Ff3C89632c3Dd62E796c0aFA5c07c4c1B2b3",
    from: "0xaaa",
    data: "0x",
    value: 0n,
  };
  const result = describeTransaction({
    tx,
    receipt: { logs: [] },
    watchAddress: "0xaaa",
    tokenTransfers: [
      {
        symbol: "FXRP",
        amount: "100",
        from: "0xaaa",
        to: "0x4c18ff3c89632c3dd62e796c0afa5c07c4c1b2b3",
        contract: "0xfxrp",
      },
    ],
  });
  assert.strictEqual(result.protocol, "firelight.finance");
  assert.ok(result.summary.includes("Vault"));
}

console.log(
  `Protocols covered: ${REQUIRED_PROTOCOLS.length}, total contracts: ${
    Object.keys(flareRouters.contracts).length
  }`
);
console.log("All flareRouters tests passed.");
