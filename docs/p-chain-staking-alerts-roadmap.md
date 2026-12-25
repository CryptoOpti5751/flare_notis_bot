# P-chain & staking alerts — build checklist

Audience: users who **`/watch` a C-chain `0x` address** (no separate P-address registration unless we add optional override).

Prerequisites for most items below: **derive or resolve the P-chain address** for each watched `0x` (same key material). Without this, P-chain-only activity is invisible.

Legend for **Effort**: S = small (days), M = medium, L = large (multi-week). **RPC**: C = existing C-chain, P = P-chain endpoint, CS = C-chain contract reads.

Reply in chat with decisions using IDs, e.g. `F1 yes, P5 yes, R3 defer`.

## Approved v1 scope (Crypto, 2026-12-25)

**In v1:** F1, F2, P1, P2, P3, P4, P5  
**F2 default:** cross-chain / stake-related alerts **ON** for every `/watch` (user can disable later).  
**Out of v1 (defer):** P6, S1–S6, R1–R5, V1, L*

Implementation order: F1 + F2 → P5 (stuck funds) → P1–P4 (export/import notifications).

## Phase 2 shipped (R1, S3, S4, S6)

**In codebase:** **R1** (validator staking rewards claimable via `ValidatorRewardManager`), **S3** (new active P-chain delegation), **S4** (stake unlock / `stakedOnP` drop), **S6** (nudge if unlocked FLR stays on P). **P3** was already covered in v1 cross-chain balance diffs.

Still **defer:** P6, S1, S2, S5, R2–R5, V1.

---

## Foundation

| ID | Alert / capability | What the user sees | How we’d implement (summary) | RPC | Effort | Notes for “all 0x watches” |
|----|------------------|-------------------|------------------------------|-----|--------|---------------------------|
| **F1** | **0x → P-address linking** | (internal; enables other alerts) | Recover pubkey from a past **outgoing C-chain tx** via explorer/RPC (`flare-tx-sdk` pattern), then `getPAddress(pubkey)`. Cache in `bot_state` or SQLite. Optional `/setpaddress` override. | C + explorer | M | Required for P-chain tx matching. Contracts-only `0x` with no outgoing tx: link fails until they send once or set P-addr manually. |
| **F2** | **Stake / cross-chain opt-in flag** | User runs `/watchstake` or env default | Extend `watchers` with `stakeAlerts: 1` or separate table; default **on** or **off** (product choice). | — | S | For “all wallets”, recommend **on by default** but allow `/watchstake off` to save RPC. |

---

## C ↔ P transfers (atomic export / import)

| ID | Alert | What the user sees | Implementation | RPC | Effort | Build? |
|----|-------|-------------------|----------------|-----|--------|--------|
| **P1** | **Export from C-chain started** | “Exported X FLR from C-chain (import to P-chain still required)” | Detect C-chain **export** txs affecting watched `0x` (atomic tx types / logs / indexer). | C | M | High value; pairs with P2/P5. |
| **P2** | **Import to P-chain completed** | “X FLR now on your P-chain balance” | P-chain txs `importP` for derived P-address; or poll `notImportedToP` cleared. | P (+C) | M | |
| **P3** | **Export from P-chain started** | “Exported from P-chain — confirm import on C-chain” | `exportP` on P-chain for watched P-address. | P | M | |
| **P4** | **Import to C-chain completed** | “X FLR arrived on C-chain (`0x…`)” | C-chain `importC` to watched `0x`; may already overlap **existing C-chain native FLR alert**. | C | S–M | Partial duplicate with current bot for final FLR credit. |
| **P5** | **Stuck cross-chain (not imported)** | “Y FLR exported but not imported yet — complete step 2” | Periodic poll SDK-style balance: `notImportedToP` / `notImportedToC` per linked key. | P + C | M | **Top confusion fix** for stakers. |
| **P6** | **Simple P-chain transfer** | “Received/sent FLR on P-chain” | Index P-chain UTXO/transfers for P-address. | P | M | Lower priority if users mostly stake, not P-to-P pay. |

---

## Validator staking (P-chain)

| ID | Alert | What the user sees | Implementation | RPC | Effort | Build? |
|----|-------|-------------------|----------------|-----|--------|--------|
| **S1** | **New delegation** | “Delegated X FLR to validator NodeID… until `<date>`” | Watch P-chain `addDelegator` txs where reward owner / stake owner maps to user P-address. | P | M | Only ~delegators (min **50k FLR** on mainnet). Still useful for linked 0x. |
| **S2** | **New validator self-bond** | Same for self-bond | `addValidator` — rare for typical holder. | P | M | **Defer** unless you target node operators. |
| **S3** | **Delegation became active** | “Delegation is now active” | Compare `getPendingValidators` vs prior snapshot for user’s delegation. | P | M | Nice confirmation after S1. |
| **S4** | **Stake period ended (unlocked on P)** | “Delegation ended — X FLR unlocked on P-chain (not on C-chain yet)” | Track `endTime` from delegation; detect unlock via stake list / balance `stakedOnP` drop. | P | M | Distinct from **S5** reminder. |
| **S5** | **Delegation ending soon** | “Delegation ends in 7 / 3 / 1 days” | Scheduled check from known `endTime` (store at S1). | P | S | High utility for renew/export planning. |
| **S6** | **Unlocked but still on P-chain** | “Unlocked N days ago — still on P-chain; export to C?” | Poll `availableOnP` after S4. | P | S | Optional nudge; can feel naggy — tune interval. |

---

## Rewards (mostly **C-chain contracts** — not P-chain RPC)

| ID | Alert | What the user sees | Implementation | RPC | Effort | Build? |
|----|-------|-------------------|----------------|-----|--------|--------|
| **R1** | **Validator staking rewards claimable** | “~X FLR unclaimed validator staking rewards (claim via Portal/stake tool)” | Poll **`ValidatorRewardManager.getStateOfRewards(rewardOwner)`** on C-chain; `rewardOwner` is user’s `0x`. Threshold to avoid noise. | CS | M | **Not** FSP/FTSO; accrues on epoch cadence (~3.5d). Docs: staking rewards **don’t expire** like FSP. |
| **R2** | **Validator staking reward claim confirmed** | “Claimed X FLR staking rewards” | Watch `ValidatorRewardManager.claim` txs from watched `0x`. | C | S | Optional; overlaps normal C-chain activity if we already alert all txs. |
| **R3** | **FSP / policy rewards claimable** | “FSP rewards available to claim (epochs A–B)” | `RewardManager.getNextClaimableRewardEpochId(beneficiary)` + epoch range; beneficiary = signing policy / `0x`. | CS | L | Different product from **S1** (FTSO/infrastructure delegation). Subset of users. |
| **R4** | **FSP rewards expiry warning** | “Claim within N epochs or rewards burn (~25 epoch window)” | Track epochs + `getRewardEpochIdsWithClaimableRewards`; warn before `RewardClaimsExpired`. | CS | L | High value for FSP delegators; irrelevant for non-delegators. |
| **R5** | **FSP rewards expired** | “Reward epoch E expired — unclaimed rewards burned” | Listen for `RewardClaimsExpired` or off-chain epoch calendar + no claim seen. | CS | M | Harsh alert; optional. |

**Copy rule:** Never say only “delegation rewards” — label **validator staking** vs **FSP** explicitly.

---

## Validator health (informational)

| ID | Alert | What the user sees | Implementation | RPC | Effort | Build? |
|----|-------|-------------------|----------------|-----|--------|--------|
| **V1** | **Your validator unhealthy** | “Validator NodeID… uptime X% / disconnected” | If user has active delegation (from S1), poll `platform.getCurrentValidators` for that NodeID. | P | M | Only when delegated; debounce to avoid flapping. |

---

## Low priority / noisy (suggest **skip** for v1)

| ID | Item | Why skip or defer |
|----|------|-------------------|
| **L1** | Alert every reward epoch accrual | Too frequent (~3.5 days); use **R1** thresholds instead. |
| **L2** | Network total stake / governance | Not personal. |
| **L3** | Validator changed delegation fee | Edge case; hard to tie to existing delegators. |

---

## Suggested phasing (opinion — you confirm)

| Phase | IDs | Rationale |
|-------|-----|-----------|
| **0** | F1, F2 | Unlock everything else |
| **1** | P1, P2, P5, P4 (if not duplicate), S1, S4, S5 | Cross-chain + core stake lifecycle |
| **2** | R1, P3, S3, S6 | Rewards + polish |
| **3** | R3, R4, V1 | FSP + validator health (subsets) |
| **Defer** | S2, P6, R5, R2, L* | Niche or noisy |

---

## Engineering dependencies (any build)

- `FLARE_PCHAIN_RPC_URL` (+ optional fallback); separate from `FLARE_RPC_URL`
- New poller or piggyback timer (do **not** block C-chain block cursor)
- Dedupe keys for P-chain tx IDs and for “reminder” alerts
- Telegram copy: link to [Flare stake tool](https://dev.flare.network/network/guides/using-flare-stake-tool) / Portal for actions we cannot perform in-bot

---

## Your decisions

Fill in or reply in chat:

```
F1:  build / defer / skip
F2:  build / defer / skip
P1–P6: ...
S1–S6: ...
R1–R5: ...
V1: ...
```