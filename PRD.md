# Flare Address Notifications — PRD (archived)

**Current behavior, commands, configuration, and deployment live in [README.md](README.md) and [docs/configuration.md](docs/configuration.md).** This file keeps the original vision and success metrics only.

## Purpose & vision

Provide users with real-time notifications of transactions involving a Flare blockchain wallet address they choose to watch. Notifications show key details clearly in Telegram.

## Target users

- Flare users (technical and non-technical)
- Bifrost users (no native notification system on that wallet)

## Success metrics

| Metric | Target |
| --- | --- |
| First deployment | Working bot with reliable alerts |
| Time to alert | Under ~2 minutes from tx confirmation |
| Cost | Low monthly hosting (e.g. single small always-on service) |
| Uptime | 99%+ when operated with healthchecks and one replica |