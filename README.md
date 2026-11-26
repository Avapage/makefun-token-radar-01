# Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Avapage/makefun-token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Avapage/makefun-token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A local-first radar for protocols whose DefiLlama record currently has no token. It ranks a modelled launch value from TVL, seven-day TVL change, and tracking age; separates protocols with a token record; and gives each ranked protocol a costed activity plan.

No-token status is a source-record observation, not proof. Implied values are a transparent scoring lens, not a price forecast. The snapshot does not confirm an airdrop or incentives.

> Preview status: this branch updates the model and dashboard. The images in `screenshots/` show the earlier 200-row build and must be replaced with captures of this 178-row build before bounty submission.

## Run it

Requires Node.js 22.18 or later. From this repository, point the entry at the competition snapshot:

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
```

The command writes `out/board.json`, the static dashboard data, the dashboard and screenshots, and `out/dossier.json`. Open `out/dashboard/index.html` in a browser to explore the board, filter by category or search, and select a protocol for its detail view.

## Model

The same formula scores every pre-token row:

```text
implied value = round(TVL × 0.25 × (1 + clamp(7d change, -60%, 120%) / 100 × 0.5) × (0.6 + min(tracking age, 1,095 days) / 1,095 × 0.4))
```

The board covers the full $50M watchlist and adds up to 160 eligible below-floor protocols selected by implied value. Protocols with a token record are shown separately using their recorded market cap.
