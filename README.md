# Flare wallet alerts

Telegram bot that watches Flare addresses and sends a message when they send or receive FLR or tokens.

Alerts include the block time in UTC, an activity summary, the counterparty, and a USD estimate when a price is available. Prices come from FTSO v2 for FLR, WFLR, and FXRP (XRP/USD), then CoinGecko, then GeckoTerminal on the `flare` network.

## Run

```bash
npm install
npm start
```

`npm start` runs `node index.js`. The process long-polls Telegram. It does not open an HTTP port unless `PORT` is set.

```bash
npm test
```

## Commands

| Command | What it does |
| --- | --- |
| `/watch <address> [nickname]` | Track a wallet. The address must be a valid 0x address. |
| `/unwatch <address>` | Stop tracking it. |
| `/list` | List wallets for this chat. Nicknames are escaped for Markdown. |
| `/status` | Last processed block, chain head, lag, RPC host, last alert time, watch count, price-source health, uptime. |
| `/health` | One RPC call and one FLR price check. |
| `/debugtx <txHash> [watchAddress]` | Classify a transaction. Does not send an alert. |
| `/replay <block>` or `/replay <from-to> [silent]` | Re-scan those blocks and send matching alerts only to you. `silent` counts matches and does not send them. Does not move the live cursor or the dedupe table. |
| `/help` | Show the command list. |

## Environment

Secrets stay in the environment. Do not commit `.env`. The process redacts `TELEGRAM_BOT_TOKEN`, RPC URLs, and `HEARTBEAT_URL` from logs.

| Variable | Required | Purpose |
| --- | --- | --- |
| `TELEGRAM_BOT_TOKEN` | yes | Bot token from BotFather. |
| `FLARE_RPC_URL` | yes | Flare C-chain JSON-RPC URL. |
| `FLARE_RPC_FALLBACK_URL` | no | Used after the primary RPC times out or errors. |
| `FLARE_CHAIN_ID` | no | Default `14` (Flare mainnet). |
| `DB_PATH` | on Railway | SQLite file. Example: `/data/watchers.db`. |
| `WATCHERS_DB_PATH` | no | Older name for the same setting. `DB_PATH` wins. |
| `PORT` | on Railway | If set, a small HTTP server listens and `GET /health` returns process liveness. |
| `ADMIN_CHAT_ID` | recommended | Receives throttled failure alerts and the weekly report. |
| `HEARTBEAT_URL` | no | GET this URL about once a minute (healthchecks.io style). |
| `DRY_RUN` | no | `1` / `true` logs alerts instead of sending them, and still marks them sent. |
| `MAX_WATCHES_PER_CHAT` | no | Cap on `/watch`. Unset means no cap. |
| `WATCH_CHAT_ALLOWLIST` | no | Comma-separated chat ids allowed to `/watch`. Unset means every chat. |
| `MAX_BLOCKS_PER_POLL` | no | Catch-up cap per poll. Default `100`. |
| `POLL_INTERVAL_MS` | no | Default `30000`. |
| `BLOCK_LAG_ALERT_BLOCKS` | no | Admin alert when cursor lag exceeds this. Default `400`. |
| `RPC_DOWN_ALERT_MS` | no | Admin alert after the RPC has been failing this long. Default `300000` (5 minutes). |
| `ADMIN_ALERT_INTERVAL_MS` | no | Minimum time between repeated admin alerts for the same condition. Default `1800000`. |
| `WEEKLY_REPORT_INTERVAL_DAYS` | no | Default `7`. |
| `WEEKLY_REPORT_INTERVAL_HOURS` | no | If set, overrides the day interval. |
| `REPLAY_MAX_BLOCKS` | no | Default `20`. |
| `RPC_TIMEOUT_MS` | no | Default `15000`. |
| `RPC_MAX_RETRIES` | no | Default `4`, with exponential backoff. |
| `HTTP_TIMEOUT_MS` | no | Axios timeout for prices, Blockscout, heartbeats, and the FTSO provider list. Default `10000`. |
| `BLOCKSCOUT_API_MODE` | no | `auto` (default), `v1`, or `v2`. See below. |
| `BLOCKSCOUT_DISABLED` | no | `1` skips internal-transaction lookups. |
| `STARTUP_LOCK_WAIT_MS` | no | How long a new process waits for the previous one to release the lock. Default `45000`. |
| `SHUTDOWN_GRACE_MS` | no | How long SIGTERM waits for the current poll. Default `20000`. |
| `LOG_LEVEL` | no | `debug` adds debug lines. Info, warn, and error are always JSON logs. |

If `DB_PATH` and `WATCHERS_DB_PATH` are both unset, the bot uses `./watchers.db`. If `/cursor/stores/user` exists (a cloud-agent checkout), it still uses `/cursor/stores/user/flare_notis_bot/watchers.db` so an older checkout keeps its file. That path is not present on Railway.

## What gets stored

`watchers`, `notified_transactions` (a row is claimed before send and marked sent only after Telegram accepts it, or after a dry-run log), `bot_state` (last processed block and report counters), and a single-row instance lock.

The first poll with an empty cursor starts at the current head. It does not backfill history. After that, a restart continues from the saved block, at most `MAX_BLOCKS_PER_POLL` blocks per poll.

Token transfers are found with `eth_getLogs` on the ERC-20 `Transfer` topic (watched address in topic1 or topic2), so a transfer sent by someone else still alerts when `tx.to` is the token contract. Direct FLR transfers come from the block's transactions. Contract-paid FLR comes from the Flare Blockscout explorer. The v2 `/internal-transactions` route hung with no bytes in testing, so `auto` mode tries it once and then uses the same host's `module=account&action=txlistinternal` API, which accepts a block range. Set `BLOCKSCOUT_API_MODE=v1` to skip the v2 probe, or `v2` to use only that route.

## Railway

The bot needs one always-on process. Use a single replica. Two replicas polling one token produce Telegram 409 conflicts.

1. Mount a volume at `/data`.
2. Set `DB_PATH=/data/watchers.db` so watches, the block cursor, dedupe rows, and report counters survive deploys.
3. Set `TELEGRAM_BOT_TOKEN`, `FLARE_RPC_URL`, and `ADMIN_CHAT_ID`. Add `FLARE_RPC_FALLBACK_URL` and `HEARTBEAT_URL` if you use them.
4. Start command: `npm start`.
5. Healthcheck path: `/health`. Railway sets `PORT`. `GET /health` is process liveness (200 while running, 503 while shutting down). It does not call the RPC. Use the Telegram `/health` command for an RPC and price check.
6. Restart policy: on failure. A second process that cannot take the database lock exits 1 so it does not poll.
7. On redeploy the old process gets SIGTERM, stops Telegram polling immediately, finishes the current block (up to `SHUTDOWN_GRACE_MS`), releases the lock, and exits. The new process waits up to `STARTUP_LOCK_WAIT_MS` for that lock before it starts polling.

Copy an existing `watchers.db` onto the volume before changing `DB_PATH`, or the new file starts with no watches and no cursor.

## Deploy checklist

- Set the env vars above. `ADMIN_CHAT_ID` is what makes RPC-down, lag, and weekly reports show up.
- Restart the single replica after deploy.
- The first run seeds the cursor at the current head. Missed history from before this version is not replayed automatically. Use `/replay <from-to>` if you want a specific range in your chat.
- Existing dedupe rows are treated as already sent, so old transactions are not announced again.
