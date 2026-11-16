[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Avapage/makefun-token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Avapage/makefun-token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# Launch Radar — a token-radar-01 entry

A radar for protocol token launches, built from one sealed DefiLlama snapshot
(`as_of` in the data; the snapshot never updates and the program never uses the network).

## Run it

    mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <dir-or-file>

`main.ts` (Node 22, standard library only) reads `snapshot.json`, writes
`board.json` (the ranked board the scorer reads), `data.js` (the dashboard's
dataset), copies `dashboard/` and `screenshots/` into the output, and writes
`dossier.json` last, with the vendored `vendor/makefun-board.ts`, byte for byte
as the scorer rebuilds it. Two runs over the same snapshot write the same bytes.

## The model (lib/model.ts, model version launch-radar-2)

Candidates: every protocol that records no token of its own, minus wrapped,
staked, bridged and versioned products of assets that already trade, exchange
products and Bitcoin products — those are set aside with their reasons, and
the snapshot's 40-slug watchlist is always ranked in full. Already-trading
protocols are shown separately at the market's own market cap.

Implied value = TVL x peer multiple x growth x durability x breadth, where the
peer multiple is the median market-cap/TVL of the snapshot's own tokenized
protocols — the protocol's category median when at least four peers carry it,
else its category family's median (one vote per category), else the global
peer median. Exchange and chain gas tokens are excluded from the peers. No
protocol name is special-cased; the dashboard's detail view recomputes each
row from the same factors and shows the working.

Each row also carries a farm signal (0-100: size, momentum, durability) and a
six-step farm plan with a cost and a time for every step, generated from the
protocol's category family, cheapest chain, size and age.
