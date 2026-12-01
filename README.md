# BTC Scalp-Race Bot — btc-race-4h-20261201-1000

[![make.fun](https://make.fun/badge/btc-race-4h-20261201-1000.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000)
[![rank](https://make.fun/badge/btc-race-4h-20261201-1000/gaiaoagoaia-art/btc-race-4h-20261201-1000-entry/rank.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000)
[![reward](https://make.fun/badge/btc-race-4h-20261201-1000/gaiaoagoaia-art/btc-race-4h-20261201-1000-entry/reward.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000)

A BTC trading bot for the make.fun 4-hour scalp race on cbBTC/USDC 1-minute
bars. It starts with $1,000 of paper money, trades long-only, and is ranked by
net PnL on the 240-bar race window.

## Strategy

Bitcoin's 1-minute market is close to a random walk with a small positive
drift (about +0.2 bps per minute on this dev window), and a full round trip
costs ~15 bps at $100 size, so short-horizon dip-buying loses money after
costs and selling tops only pays when tops actually revert — on this dev
window they do not (Bollinger tops kept drifting up, so the top-selling
ladder that worked on an earlier window loses here). The bot therefore runs
a **mean-reversion scalp around a short moving average on a mostly-invested
core**:

- **Starter:** buy 100% of cash on the first bar, harvesting the drift.
- **Scalp:** sell a $100 slice when the close stretches above the 20-bar
  moving average (+20 bps), buy it back when the close dips below the
  average (−10 bps). Slices are $100 (the minimum notional), the cheapest
  possible trade. The position never falls below 60% of equity, so a rally
  is never fully missed.
- **Pace booster:** the race needs at least 20 trades per 240 bars, and
  quiet or grinding windows starve a slow average of signals. The bot
  tracks its own trade pace against one trade per ten bars; falling two
  trades behind switches it to a 10-bar average with a tighter band
  (+10 bps / at the average) and a 55% floor, falling four behind to a
  5-bar average (+8 bps / at the average) and a 50% floor. On this dev
  window the booster keeps every rolling 240-bar window at 20+ trades.
- **Drawdown guardrail:** if equity falls more than 6% from its peak,
  flatten and pause new entries for 60 bars.

The bot is fully deterministic (no clock, no randomness, no environment
reads; all arithmetic on bar closes is integer) and uses only the kit's
`vendor/makefun-bars.ts` protocol shim plus the standard library.

## Dev-window grade (kit `grade-local`, `--driver process`)

- Net PnL: **+$12.303696 USDC** (return +1.230%)
- Trades: **144** (guardrails met)
- Max drawdown: **2.82%** (guardrail: ≤ 25%)
- Fees paid: $6.486256; 0 rejected orders; net PnL at 2x fees still +$5.751279
- Two graded executions produced byte-identical action logs
  (`action_log_sha256 597ecb326537f40d5f1ff8e084152c7459e770011954591218acf90c757e637e`);
  a second `grade-local` run reproduced the same hash
- Walk-forward (4 folds of 360 bars, fresh start each): PnL −$9.78 / −$6.02 /
  +$13.98 / +$0.94 with 34–39 trades per fold, against buy-and-hold
  −$10.16 / −$2.71 / +$22.95 / +$3.95 — the bot beats buy-and-hold in the
  first down fold, loses more in the second, and gives up upside in the
  rally fold, as expected for a mostly-invested scalper
- Time-of-day-matched 240-bar windows (the race runs 10:15–14:15Z, same hours
  as dev bars 15–255): 22 trades on the matching slice; every rolling
  240-bar window of the dev data gives 20+ trades (minimum 20, median 24)
