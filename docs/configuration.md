# Configuration

Secrets stay in the environment. Do not commit `.env`. Copy [`.env.example`](../.env.example) and fill in values. The process redacts `TELEGRAM_BOT_TOKEN`, RPC URLs, and `HEARTBEAT_URL` from logs.

## Required

| Variable | Purpose |
| --- | --- |
| `TELEGRAM_BOT_TOKEN` | Bot token from [BotFather](https://t.me/BotFather). |
| `FLARE_RPC_URL` | Flare **C-chain** EVM JSON-RPC HTTPS URL (`eth_*`). Use your provider’s **Standard EVM / C-chain** endpoint, not P-chain (`/ext/P`). Example (Ankr): `https://rpc.ankr.com/flare/<your-project-token>`. Public fallback: `https://flare-api.flare.network/ext/C/rpc`. If you paste the official **P-chain** URL (`…/ext/P`), block alerts and `/status` fail with `eth_blockNumber` ill-formed while cross-chain balance polls may still look fine. |

## Recommended for production

| Variable | Purpose |
| --- | --- |
| `FLARE_RPC_FALLBACK_URL` | Second C-chain URL (different host), used after the primary times out or errors. Public emergency fallback: `https://flare-api.flare.network/ext/C/rpc`. |
| `ADMIN_CHAT_ID` | Receives throttled failure alerts and the weekly report. Does **not** expose other users' wallet lists via Telegram commands. |
| `DB_PATH` | SQLite file path. Example on Railway: `/data/watchers.db`. |
| `HEARTBEAT_URL` | GET this URL about once a minute (healthchecks.io style). |
| `PORT` | If set, a small HTTP server listens and `GET /health` returns process liveness (Railway injects this). |

## Database and paths

| Variable | Purpose |
| --- | --- |
| `WATCHERS_DB_PATH` | Older name for `DB_PATH`. `DB_PATH` wins when both are set. |
| Default | If neither is set: `./watchers.db`. If `/cursor/stores/user` exists (cloud-agent checkout), the bot uses `/cursor/stores/user/flare_notis_bot/watchers.db`. That path is not present on Railway. |

## Public multi-user bot

| Variable | Purpose |
| --- | --- |
| `DM_ONLY` | `true` / `1` — reject commands from groups and supergroups; only private chats. Recommended for public bots. Pair with BotFather **`/setjoingroups` → Disable**. |
| `MAX_WATCHES_PER_CHAT` | Cap on `/watch`. Unset means no cap. For a public bot, consider `10`–`25`. |
| `WATCH_CHAT_ALLOWLIST` | Comma-separated chat ids allowed to `/watch`. Unset means every chat. |
| `SHOW_GLOBAL_BOT_METRICS` | `true` only if you want global watch/chat counts in admin `/status`. Default off. |

## Cross-chain (C ↔ P)

| Variable | Purpose |
| --- | --- |
| `FLARE_PCHAIN_RPC_URL` | Optional P-chain JSON-RPC URL for documentation; balance polling uses the **same host** as `FLARE_RPC_URL` via the Flare SDK (Ankr C-chain project URLs usually work for P-chain API calls on that origin). |
| `CROSS_CHAIN_POLL_INTERVAL_MS` | How often to poll export/import balances. Default `60000` (60s). Minimum `5000`. |
| `CROSS_CHAIN_DISABLED` | `1` / `true` disables the cross-chain poller entirely. |
| `CROSS_CHAIN_ALERT_EXISTING_STUCK` | Default on: alert once when a newly linked wallet already has funds waiting to import. Set `0` to skip that first snapshot. |

## Validator staking and P-chain stake nudges

| Variable | Purpose |
| --- | --- |
| `VALIDATOR_STAKING_REWARDS_DISABLED` | `1` skips **R1** validator staking reward claimable alerts. |
| `VALIDATOR_STAKING_REWARD_MIN_FLR` | Minimum claimable FLR before R1 alerts (default `1`). |
| `VALIDATOR_STAKING_REWARD_STEP_FLR` | R1 re-alert bucket size in FLR as rewards accrue (default `1`). |
| `STAKE_DELTA_MIN_FLR` | Minimum unstaked FLR change to fire **S4** (default `1`). |
| `STAKE_UNLOCKED_NUDGE_DAYS` | Days after **S4** before **S6** nudge if FLR still on P-chain (default `3`). |
| `STAKE_UNLOCKED_MIN_FLR_ON_P` | Minimum P-chain liquid balance for **S6** (default `10`). |

## Chain and polling

| Variable | Purpose |
| --- | --- |
| `FLARE_CHAIN_ID` | Default `14` (Flare mainnet). |
| `MAX_BLOCKS_PER_POLL` | Catch-up cap per poll. Default `100`. |
| `POLL_INTERVAL_MS` | Delay between polls when the cursor is at chain head. Default `30000` (30s). Minimum `500`. Lower values (for example `8000`) reduce alert latency but increase RPC load. |
| `POLL_CATCHUP_INTERVAL_MS` | Delay between polls while the cursor is still behind head. Default `2000` (2s), capped by `POLL_INTERVAL_MS` when unset. |
| `BLOCK_LAG_ALERT_BLOCKS` | Admin alert when cursor lag exceeds this. Default `400`. |
| `DRY_RUN` | `1` / `true` logs alerts instead of sending them, and still marks them sent. |

## RPC, HTTP, and explorer

| Variable | Purpose |
| --- | --- |
| `RPC_TIMEOUT_MS` | Default `15000`. |
| `RPC_MAX_RETRIES` | Default `4`, with exponential backoff. |
| `RPC_BACKOFF_MS` | Initial retry backoff for RPC calls. Default `400`. |
| `HTTP_TIMEOUT_MS` | Axios timeout for prices, Blockscout, heartbeats, and the FTSO provider list. Default `10000`. |
| `BLOCKSCOUT_API_MODE` | `auto` (default), `v1`, or `v2`. The v2 `/internal-transactions` route hung with no bytes in testing, so `auto` tries it once and then uses the same host's `module=account&action=txlistinternal` API, which accepts a block range. Set `v1` to skip the v2 probe, or `v2` to use only that route. |
| `BLOCKSCOUT_DISABLED` | `1` skips internal-transaction lookups. |
| `FLARE_CCHAIN_EXPLORER_BASE` | C-chain explorer links in alerts (default `https://flare-explorer.flare.network`). |
| `FLARE_PCHAIN_EXPLORER_BASE` | P-chain staking alert links (default `https://flare.space/dapp/p-chain-explorer`). |
| `FASSETS_EXPLORER_BASE` | FAssets mint/redeem alert links (default `https://flare.space/dapp/fassets-explorer`). |
| `FASSETS_EXPLORER_NETWORK` | Query param for FAssets explorer (default `flr`). |

## Admin alerts and reports

| Variable | Purpose |
| --- | --- |
| `RPC_DOWN_ALERT_MS` | Admin alert after the RPC has been failing this long. Default `300000` (5 minutes). |
| `ADMIN_ALERT_INTERVAL_MS` | Minimum time between repeated admin alerts for the same condition. Default `1800000`. |
| `WEEKLY_REPORT_INTERVAL_DAYS` | Default `7`. |
| `WEEKLY_REPORT_INTERVAL_HOURS` | If set, overrides the day interval. |

## Retention and lifecycle

| Variable | Purpose |
| --- | --- |
| `NOTIFICATION_RETENTION_DAYS` | Delete **sent** dedupe rows older than this (default `90`). Set `0` to disable pruning. |
| `NOTIFICATION_PRUNE_INTERVAL_MS` | Min time between retention prunes. Default `3600000` (1 hour). |
| `STARTUP_LOCK_WAIT_MS` | How long a new process waits for the previous one to release the lock. Default `45000`. |
| `SHUTDOWN_GRACE_MS` | How long SIGTERM waits for the current poll. Default `20000`. |
| `LOG_LEVEL` | `debug` adds debug lines. Info, warn, and error are always JSON logs. |

## What gets stored

SQLite holds:

- `watchers` — chat id, address, optional nickname, optional linked P-chain address, `cross_chain_alerts` flag (default on)
- `notified_transactions` — per-chat dedupe; sent rows pruned after `NOTIFICATION_RETENTION_DAYS`
- `bot_state` — cursor, cross-chain balance snapshots, report counters, prune timestamps
- Single-row instance lock

Users run `/forget` to delete watches and dedupe rows for their chat only. Logs redact wallet addresses and Telegram chat ids in structured fields (RPC tokens are still redacted from env).

The first poll with an empty cursor starts at the current head (no backfill). After that, restarts continue from the saved block, at most `MAX_BLOCKS_PER_POLL` blocks per poll.

Cross-chain alerts use `@flarenetwork/flare-tx-sdk` balance polling; they do not share the block cursor used for C-chain transaction alerts.

Token transfers are found with `eth_getLogs` on the ERC-20 `Transfer` topic (watched address in topic1 or topic2). Direct FLR comes from block transactions; contract-paid FLR comes from Blockscout.