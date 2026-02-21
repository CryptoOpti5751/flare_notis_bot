# Flare Transaction Alerts Telegram Bot - Project Requirements Document

## 1) Purpose & Vision

Provide users with real-time notifications of transactions involving a Flare blockchain wallet address they choose to watch. Notifications show key details clearly and immediately in Telegram.

## 2) Target Users

- Flare blockchain users both technical and non-technical

- Bifrost wallet users (as Bifrost has no notification system, these users can particularly benefit from this bot)


## 3) Core Features

**User Actions**

- /start → welcome + instructions

- /watch <wallet_address> → begin watching address

- /unwatch <wallet_address> → stop watching

- /list → list watched addresses

- /- help → usage instructions

**Notifications**

When a watched address has a transaction:

- Date

- Time

- Token Amount

- Token (FLR or other)

- Estimated USD Value

- Direction (Sent / Received)

- Send Address

- Receive Address

- Method / What happened (e.g., swap, transfer, contract call)

**Backend Behavior**

- Persist user → address mappings

- Poll or subscribe to new transactions

- Throttle to avoid duplicates

- Format and send messages to Telegram

## 4) Success Metrics
| Metric | Target |
|:----------|:---------|
| First deployment | Working bot with reliable alerts |
| Time to alert	| <2 minutes from tx confirmation |
| Cost | 💸 ≤ $10/month (scalable) |
| Uptime | 99%+ |
