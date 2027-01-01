const { spawnSync } = require("child_process");
const path = require("path");

const tests = [
  "duplicate-alerts.test.js",
  "price.test.js",
  "txDescribe.test.js",
  "debugTx.test.js",
  "flareRouters.test.js",
  "flareLogResolve.test.js",
  "ddMintFuse.test.js",
  "hpManaRewards.test.js",
  "flareSystemRewards.test.js",
  "flareForwardBondRewards.test.js",
  "flareCatFxrpReward.test.js",
  "internalTransferAlerts.test.js",
  "wflrWrap.test.js",
  "digitalDynamixRewards.test.js",
  "ftsoProviders.test.js",
  "dbPath.test.js",
  "cursor.test.js",
  "explorerUrls.test.js",
  "txFee.test.js",
  "txDisplay.test.js",
  "fassetsDescribe.test.js",
  "projectMeta.test.js",
  "notify.test.js",
  "incoming.test.js",
  "blockscout.test.js",
  "commands.test.js",
  "telegramMenus.test.js",
  "currency.test.js",
  "chainRetry.test.js",
  "chainValidate.test.js",
  "report.test.js",
  "httpHealth.test.js",
  "shutdown.test.js",
  "hydrateBlock.test.js",
  "watchers.test.js",
  "privacy.test.js",
  "logRedact.test.js",
  "forget.test.js",
  "crossChainDiff.test.js",
  "crossChainDb.test.js",
  "stakeDiff.test.js",
  "stakingRewards.test.js",
  "stakeLinks.test.js",
];

for (const file of tests) {
  const result = spawnSync(process.execPath, [path.join(__dirname, file)], {
    stdio: "inherit",
  });
  if (result.status !== 0) {
    process.exit(result.status || 1);
  }
}

console.log(`ran ${tests.length} test files`);
