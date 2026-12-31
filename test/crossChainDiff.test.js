const assert = require("assert");
const {
  diffCrossChainEvents,
  snapshotFromBalance,
  notificationId,
  formatFlrWei,
} = require("../crossChainDiff");

function snap(overrides) {
  return {
    availableOnC: "1000000000000000000",
    availableOnP: "0",
    notImportedToC: "0",
    notImportedToP: "0",
    ...overrides,
  };
}

async function main() {
  assert.deepStrictEqual(diffCrossChainEvents(null, snap(), { alertExistingStuck: false }), []);

  const existing = diffCrossChainEvents(null, snap({ notImportedToP: "500000000000000000" }), {});
  assert.strictEqual(existing.length, 1);
  assert.strictEqual(existing[0].type, "P5");
  assert.strictEqual(existing[0].lane, "c_to_p");

  const p1 = diffCrossChainEvents(
    snap({ notImportedToP: "0" }),
    snap({ notImportedToP: "2000000000000000000" })
  );
  assert.strictEqual(p1.length, 1);
  assert.strictEqual(p1[0].type, "P1");

  const p2 = diffCrossChainEvents(
    snap({ notImportedToP: "2000000000000000000", availableOnP: "0" }),
    snap({ notImportedToP: "0", availableOnP: "2000000000000000000" })
  );
  assert.ok(p2.some((event) => event.type === "P2"));

  const fastImport = diffCrossChainEvents(
    snap({
      availableOnC: "5000000000000000000",
      availableOnP: "1000000000000000000",
      notImportedToP: "0",
    }),
    snap({
      availableOnC: "3000000000000000000",
      availableOnP: "3000000000000000000",
      notImportedToP: "0",
    })
  );
  assert.strictEqual(fastImport.length, 1);
  assert.strictEqual(fastImport[0].type, "P2");
  assert.strictEqual(fastImport[0].amountWei, 2_000_000_000_000_000_000n);

  const id = notificationId({
    type: "P1",
    chatId: "1",
    address: "0x" + "ab".repeat(20),
    amountWei: 1n,
    stuckWei: 2n,
  });
  assert.ok(id.startsWith("cross:p1:1:"));

  assert.strictEqual(formatFlrWei(1000000000000000000n), "1");

  const sdkSnap = snapshotFromBalance({
    availableOnC: 1n,
    availableOnP: 0n,
    notImportedToC: 0n,
    notImportedToP: 0n,
  });
  assert.strictEqual(sdkSnap.availableOnC, "1");

  console.log("crossChainDiff.test.js: all assertions passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});