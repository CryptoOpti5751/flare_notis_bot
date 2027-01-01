# Flare Address Notifications

Open-source Telegram bot for [Flare](https://flare.network/) mainnet: watch 0x wallets, get labeled tx alerts (transfers, DeFi, rFLR, NFTs), cross-chain & P-chain staking nudges, fiat estimates via FTSO/CoinGecko. Self-host with Node.js. Not a wallet—no keys.

Alerts include block time in **UTC**, a human-readable **activity** line, token legs, and a fiat estimate in your chosen currency (default **USD**, set with `/currency`) plus source attribution such as **Price data by Flare FTSO** or **Powered by CoinGecko API**. The bot **polls new blocks**; it is not a wallet and does not hold keys. **Not financial advice.**

It's designed to give users **clear, timely Telegram notifications** for addresses they care about without needing to read blockchain explorers themselves. 
Built for everyday Flare users in particular users of wallets without built-in notifications for Flare transactions e.g. **Bifrost**, some **cold wallets** and anyone who wants to receive consistent notification details no matter what wallet they choose to use.

![Telegram alert: WETH transfer with watch nickname and USD (CG)](docs/images/sample-alert.png)

**Limits:** Flare **mainnet** only (`FLARE_CHAIN_ID` 14). Typical latency is on the order of **15–45 seconds** with default polling ([details](#notification-latency)). Success targets from the original product doc: working alerts, usually under ~2 minutes from confirmation, low hosting cost, high uptime when self-hosted responsibly.

## Features

**C-chain activity**

- Native FLR and ERC-20 transfers, including transfers where `tx.to` is the token contract (via `eth_getLogs`)
- Contract-paid FLR via Flare Blockscout internals
- Activity classification: swaps, liquidity, rFLR claims, BlazeSwap FTSO / delegation claims (with provider name), Digital Dynamix NFT mint / fuse / rewards, FlareForward FSP and bond claims, HP/Mana rewards, and more—driven by [`txDescribe.js`](txDescribe.js) and [`flareRouters.json`](flareRouters.json)

**Cross-chain and staking**

- C↔P export / import and funds waiting to import (`/crosschain`, `/setpaddress`)
- Validator staking rewards claimable on C-chain (**R1**), P-chain delegation active / unlock (**S3** / **S4**), and nudge if unlocked FLR stays on P (**S6**)

![Telegram alert: cross-chain import to P-chain completed, with linked P-address and stake tool guide](docs/images/sample-alert-cross-chain-import.png)

**Pricing**

- FTSO v2 for FLR, WFLR, and FXRP, then CoinGecko, then GeckoTerminal on `flare`

**rFLR rewards claim** (classified activity, not a generic transfer): project name and ID, claim month, FTSO USD, and the wFLR price-estimate footnote when rFLR has no direct quote.

![Telegram alert: rFLR rewards claim (Enosys, November 2026) with FTSO USD and wFLR estimate note](docs/images/sample-alert-rflr-rewards.png)

See [P-chain & staking roadmap](docs/p-chain-staking-alerts-roadmap.md) for shipped vs deferred alert types.

## Quick start (self-host)

**Requirements:** Node.js **22** (matches [CI](.github/workflows/test.yml)), npm, a Telegram bot token, and a Flare **C-chain** RPC URL.

1. Clone the repo and install dependencies: `npm install`
2. Copy env template: `cp .env.example .env` and set at least `TELEGRAM_BOT_TOKEN` and `FLARE_RPC_URL` (must be C-chain, not `/ext/P`)
3. Optional: set `ADMIN_CHAT_ID` (your Telegram user/chat id) for RPC lag and weekly operator messages
4. Run: `npm start` (`node index.js` long-polls Telegram; no HTTP port unless `PORT` is set)
5. Open a **private DM** with your bot → `/watch <0x-address> [nickname]`

Full environment reference: **[docs/configuration.md](docs/configuration.md)**.

```bash
npm test
```

Runs the test suite (`node test/run.js`). CI runs `npm ci` and `npm test` on push and pull request.

## Commands

Telegram shows these in the **/** menu (registered at startup via `setMyCommands`). `/start` and `/help` also send a **reply keyboard** (persistent keypad) plus **inline buttons** for common actions. `/forget` and the Forget button always ask for confirmation before deleting data. `/watch` and `/unwatch` with no address open guided prompts (paste address, or pick a wallet to remove).

| Command | What it does |
| --- | --- |
| `/start` | Welcome text, command list, keyboards; otherwise same as `/help` (full list + keyboards) |
| `/watch <address> [nickname]` | Track a wallet (`0x` address required); bare `/watch` prompts for input |
| `/unwatch <address>` | Stop tracking it; bare `/unwatch` shows pick-a-wallet buttons |
| `/list` | Wallets for this chat (nicknames escaped for Markdown) |
| `/forget` | Delete all watches and notification history for this chat (confirmation required) |
| `/cancel` | Cancel an in-progress Add wallet / setpaddress prompt |
| `/crosschain on\|off [address]` | Toggle C↔P export/import alerts (on by default for new watches) |
| `/crosschain status` | Per-watch link status and cross-chain poller health |
| `/setpaddress <0x> <P-address>` | Manually link a watched C-chain wallet to its P-address |
| `/currency [code\|list]` | Fiat currency for alert price estimates (default USD) |
| `/status` | Cursor, lag, RPC host, last alert time, watch count, price health, uptime |
| `/health` | One RPC call and one FLR price check |
| `/debugtx <txHash> [watchAddress]` | Classify a transaction (no alert sent) |
| `/help` | Show the command list |

## Notification latency

The bot scans **new blocks on a timer**, not over a WebSocket. When caught up, a transaction is usually noticed on the **next poll** after its block, plus RPC time. With `POLL_INTERVAL_MS=30000`, expect roughly **15–45 seconds**, not sub-second delivery.

If `/status` shows high **Lag**, the cursor is behind—tune RPC, `MAX_BLOCKS_PER_POLL`, or `POLL_CATCHUP_INTERVAL_MS`. To tighten alerts: try `POLL_INTERVAL_MS` of `8000`–`12000`, a fast primary RPC plus `FLARE_RPC_FALLBACK_URL` on another host, and keep lag at `0` or `1`. Optional: `BLOCKSCOUT_DISABLED=1` trades away some internal-FLR paths for speed. Sub-second delivery would need a future `newHeads` / subscription design.

## Railway

Single replica only—two processes on one bot token cause Telegram 409 conflicts.

1. Volume at `/data`, `DB_PATH=/data/watchers.db`
2. `TELEGRAM_BOT_TOKEN`, `FLARE_RPC_URL`, `ADMIN_CHAT_ID` (+ optional `FLARE_RPC_FALLBACK_URL`, `HEARTBEAT_URL`)
3. Start: `npm start`; healthcheck: `GET /health` on `PORT` (process liveness, not RPC)
4. Copy an existing `watchers.db` onto the volume before switching paths, or watches and cursor start empty

Deploy checklist: boot checks C-chain `eth_chainId`; first run seeds cursor at head (no backfill); dedupe rows prevent re-announcing old txs.

## User privacy (public bot)

- Each chat only sees its own watches via `/list` and only gets alerts for addresses it registered
- `/forget` removes that chat’s data only
- Global metrics in `/status` require `SHOW_GLOBAL_BOT_METRICS=true` **and** `ADMIN_CHAT_ID`
- The host can still read `watchers.db` on the server—protect the volume and backups
- Use **`DM_ONLY=true`** and disable group joins in BotFather for a public instance

## Project layout

| Area | Files |
| --- | --- |
| Block scan & alerts | [`flareWatcher.js`](flareWatcher.js), [`notify.js`](notify.js) |
| Activity labels | [`txDescribe.js`](txDescribe.js), `*Rewards.js`, [`digitalDynamixNft.js`](digitalDynamixNft.js) |
| Protocol registry | [`flareRouters.json`](flareRouters.json) |
| Cross-chain / P-chain | [`crossChainWatcher.js`](crossChainWatcher.js), [`flareNetwork.js`](flareNetwork.js) |
| Telegram commands | [`commands.js`](commands.js), [`privacy.js`](privacy.js) |
| Storage | [`db.js`](db.js) |

New Flare protocols are usually a small classifier plus a `flareRouters.json` entry and tests.

## Contributing

Issues and pull requests on GitHub are welcome but there is no guarantee that I will implement these requests and besides recognition as a contributor, please be aware that there will be no remuneration for such contributions.

For behavior changes, run `npm test` and mention which alert types you exercised. Large registry or classifier additions are easier to review with a focused test in `test/`.

**Issues & pull requests are for bugs and features only, don't use them to report security vunerabilities (refer to the next section)**

## Security & contact details

If any security issues are detected please do not disclose how to exploit them publicly. Contact me as soon as possible & I will work to resolve them.

Please contact me via: [X DM](https://x.com/CryptoOpti5751), [Email](mailto:cryptooptimist2025@gmail.com) or [Telegram DM](https://t.me/CryptoOpti5751).

## License

[ISC](LICENSE)
