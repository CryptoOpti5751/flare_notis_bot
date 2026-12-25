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
| `/forget` | Delete all watches and notification history for this chat. |
| `/crosschain on\|off [address]` | Toggle C↔P export/import alerts (on by default for new watches). |
| `/crosschain status` | Per-watch link status and cross-chain poller health. |
| `/setpaddress <0x> <P-address>` | Manually link a watched wallet to its P-chain address. |
| `/help` | Show the command list. |

## Environment

Secrets stay in the environment. Do not commit `.env`. The process redacts `TELEGRAM_BOT_TOKEN`, RPC URLs, and `HEARTBEAT_URL` from logs.

| Variable | Required | Purpose |
| --- | --- | --- |
| `TELEGRAM_BOT_TOKEN` | yes | Bot token from BotFather. |
| `FLARE_RPC_URL` | yes | Flare **C-chain** EVM JSON-RPC HTTPS URL (`eth_*`). Use your provider’s **Standard EVM / C-chain** endpoint, not P-chain (`/ext/P`). Example (Ankr): `https://rpc.ankr.com/flare/<your-project-token>`. Public fallback shape: `https://flare-api.flare.network/ext/C/rpc`. If you paste the official **P-chain** URL (`…/ext/P`), block alerts and `/status` fail with `eth_blockNumber` ill-formed while cross-chain balance polls may still look fine. |
| `FLARE_RPC_FALLBACK_URL` | no | Second C-chain URL (different host), used after the primary times out or errors. Public emergency fallback: `https://flare-api.flare.network/ext/C/rpc`. |
| `FLARE_PCHAIN_RPC_URL` | no | Optional P-chain JSON-RPC URL for documentation; balance polling uses the **same host** as `FLARE_RPC_URL` via the Flare SDK (Ankr C-chain project URLs usually work for P-chain API calls on that origin). |
| `CROSS_CHAIN_POLL_INTERVAL_MS` | no | How often to poll export/import balances. Default `60000` (60s). Minimum `5000`. |
| `CROSS_CHAIN_DISABLED` | no | `1` / `true` disables the cross-chain poller entirely. |
| `CROSS_CHAIN_ALERT_EXISTING_STUCK` | no | Default on: alert once when a newly linked wallet already has funds waiting to import. Set `0` to skip that first snapshot. |
| `VALIDATOR_STAKING_REWARDS_DISABLED` | no | `1` skips **R1** validator staking reward claimable alerts. |
| `VALIDATOR_STAKING_REWARD_MIN_FLR` | no | Minimum claimable FLR before R1 alerts (default `1`). |
| `VALIDATOR_STAKING_REWARD_STEP_FLR` | no | R1 re-alert bucket size in FLR as rewards accrue (default `1`). |
| `STAKE_DELTA_MIN_FLR` | no | Minimum unstaked FLR change to fire **S4** (default `1`). |
| `STAKE_UNLOCKED_NUDGE_DAYS` | no | Days after **S4** before **S6** nudge if FLR still on P-chain (default `3`). |
| `STAKE_UNLOCKED_MIN_FLR_ON_P` | no | Minimum P-chain liquid balance for **S6** (default `10`). |
| `FLARE_CHAIN_ID` | no | Default `14` (Flare mainnet). |
| `DB_PATH` | on Railway | SQLite file. Example: `/data/watchers.db`. |
| `WATCHERS_DB_PATH` | no | Older name for the same setting. `DB_PATH` wins. |
| `PORT` | on Railway | If set, a small HTTP server listens and `GET /health` returns process liveness. |
| `ADMIN_CHAT_ID` | recommended | Receives throttled failure alerts and the weekly report. Does **not** expose other users' wallet lists via Telegram commands. |
| `HEARTBEAT_URL` | no | GET this URL about once a minute (healthchecks.io style). |
| `DRY_RUN` | no | `1` / `true` logs alerts instead of sending them, and still marks them sent. |
| `MAX_WATCHES_PER_CHAT` | no | Cap on `/watch`. Unset means no cap. For a public bot, consider `10`–`25`. |
| `SHOW_GLOBAL_BOT_METRICS` | no | `true` only if you want global watch/chat counts in admin `/status`. Default off. |
| `NOTIFICATION_RETENTION_DAYS` | no | Delete **sent** dedupe rows older than this (default `90`). Set `0` to disable pruning. |
| `NOTIFICATION_PRUNE_INTERVAL_MS` | no | Min time between retention prunes. Default `3600000` (1 hour). |
| `WATCH_CHAT_ALLOWLIST` | no | Comma-separated chat ids allowed to `/watch`. Unset means every chat. |
| `DM_ONLY` | no | `true` / `1` — reject commands from groups and supergroups; only private chats with the bot. Recommended for public bots. |
| `MAX_BLOCKS_PER_POLL` | no | Catch-up cap per poll. Default `100`. |
| `POLL_INTERVAL_MS` | no | Delay between polls when the cursor is at chain head. Default `30000` (30s). Lower values (for example `8000`) reduce alert latency but increase RPC load. Minimum `500`. |
| `POLL_CATCHUP_INTERVAL_MS` | no | Delay between polls while the cursor is still behind head (`lag > 0` or range capped). Default `2000` (2s), capped by `POLL_INTERVAL_MS` when unset. |
| `BLOCK_LAG_ALERT_BLOCKS` | no | Admin alert when cursor lag exceeds this. Default `400`. |
| `RPC_DOWN_ALERT_MS` | no | Admin alert after the RPC has been failing this long. Default `300000` (5 minutes). |
| `ADMIN_ALERT_INTERVAL_MS` | no | Minimum time between repeated admin alerts for the same condition. Default `1800000`. |
| `WEEKLY_REPORT_INTERVAL_DAYS` | no | Default `7`. |
| `WEEKLY_REPORT_INTERVAL_HOURS` | no | If set, overrides the day interval. |
| `RPC_TIMEOUT_MS` | no | Default `15000`. |
| `RPC_MAX_RETRIES` | no | Default `4`, with exponential backoff. |
| `RPC_BACKOFF_MS` | no | Initial retry backoff for RPC calls. Default `400`. |
| `HTTP_TIMEOUT_MS` | no | Axios timeout for prices, Blockscout, heartbeats, and the FTSO provider list. Default `10000`. |
| `BLOCKSCOUT_API_MODE` | no | `auto` (default), `v1`, or `v2`. See below. |
| `BLOCKSCOUT_DISABLED` | no | `1` skips internal-transaction lookups. |
| `STARTUP_LOCK_WAIT_MS` | no | How long a new process waits for the previous one to release the lock. Default `45000`. |
| `SHUTDOWN_GRACE_MS` | no | How long SIGTERM waits for the current poll. Default `20000`. |
| `LOG_LEVEL` | no | `debug` adds debug lines. Info, warn, and error are always JSON logs. |

If `DB_PATH` and `WATCHERS_DB_PATH` are both unset, the bot uses `./watchers.db`. If `/cursor/stores/user` exists (a cloud-agent checkout), it still uses `/cursor/stores/user/flare_notis_bot/watchers.db` so an older checkout keeps its file. That path is not present on Railway.

## What gets stored

`watchers` (chat id, address, optional nickname, optional linked P-chain address, `cross_chain_alerts` flag default on), `notified_transactions` (per-chat dedupe; sent rows are pruned after `NOTIFICATION_RETENTION_DAYS`), `bot_state` (cursor, cross-chain balance snapshots, report counters, prune timestamps), and a single-row instance lock. Users can run `/forget` to delete their watches and dedupe rows for this chat.

Cross-chain alerts (export/import and funds waiting to import) use `@flarenetwork/flare-tx-sdk` balance polling; they do not share the block cursor used for C-chain transaction alerts.

Logs redact wallet addresses and Telegram chat ids in structured fields (RPC tokens still redacted from env).

The first poll with an empty cursor starts at the current head. It does not backfill history. After that, a restart continues from the saved block, at most `MAX_BLOCKS_PER_POLL` blocks per poll.

Token transfers are found with `eth_getLogs` on the ERC-20 `Transfer` topic (watched address in topic1 or topic2), so a transfer sent by someone else still alerts when `tx.to` is the token contract. Direct FLR transfers come from the block's transactions. Contract-paid FLR comes from the Flare Blockscout explorer. The v2 `/internal-transactions` route hung with no bytes in testing, so `auto` mode tries it once and then uses the same host's `module=account&action=txlistinternal` API, which accepts a block range. Set `BLOCKSCOUT_API_MODE=v1` to skip the v2 probe, or `v2` to use only that route.

## Notification latency

The bot scans **new blocks on a timer**, not over a WebSocket. When you are caught up, a transaction is usually noticed on the **next poll** after its block is finalized, plus RPC time to load the block and build the message. With the default `POLL_INTERVAL_MS=30000`, typical delay is on the order of **15–45 seconds**, not sub-second.

If `/status` shows **Lag** above a few blocks, the watcher is behind (slow RPC, many watches, or a long catch-up after deploy). While behind, each poll only advances up to `MAX_BLOCKS_PER_POLL` blocks; the new `POLL_CATCHUP_INTERVAL_MS` makes follow-up polls run every ~2s until lag reaches zero.

To tighten alerts on Railway without code changes:

1. Set `POLL_INTERVAL_MS` to `8000`–`12000` (8–12s between polls when caught up).
2. Keep a fast primary RPC (`FLARE_RPC_URL`, e.g. Ankr C-chain) and a reliable `FLARE_RPC_FALLBACK_URL` on a **different** host.
3. Run `/status` after a tx: **Lag** should be `0` or `1`. If it is hundreds, fix RPC or raise `MAX_BLOCKS_PER_POLL` (for example `200`) while lag is high.
4. Optional: `BLOCKSCOUT_DISABLED=1` skips internal-transfer lookups (slightly faster polls; you may miss rare contract-internal FLR paths).

Sub-second alerts would need a future `eth_subscribe` / `newHeads` or mempool watcher; the current design trades latency for simplicity and SQLite dedupe.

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

## User privacy (public bot)

- Each Telegram chat only sees its own watches via `/list` and only receives alerts for wallets it registered with `/watch`.
- **`/forget`** removes all watches and notification history for the current chat only.
- **`/status`** shows global watch counts only when `SHOW_GLOBAL_BOT_METRICS=true` and only to `ADMIN_CHAT_ID`; other users see only their own watch count.
- **`ADMIN_CHAT_ID` is safe to keep** for RPC/lag alerts and weekly stats (no user addresses). It does not expose user data by itself.
- You (the host) can still read `watchers.db` on the server; do not share that file or Railway volume access.
- Set **`DM_ONLY=true`** so commands only work in a private chat (groups get a short “use DM” reply). Pair with BotFather **`/setjoingroups` → Disable** so the bot cannot be added to groups at all.
- Tell users to message the bot in a **private DM**, not a shared group, unless they intend to share alerts with that group.

## Deploy checklist

- Set the env vars above. `ADMIN_CHAT_ID` is what makes RPC-down, lag, and weekly reports show up.
- On boot the process calls `eth_chainId` on `FLARE_RPC_URL` and exits if it is not **Flare C-chain** (`FLARE_CHAIN_ID`, default `14`) or if the URL looks like a P-chain endpoint.
- Restart the single replica after deploy.
- The first run seeds the cursor at the current head. Missed history from before deploy is not backfilled automatically; only new blocks from that point receive alerts.
- Existing dedupe rows are treated as already sent, so old transactions are not announced again.
