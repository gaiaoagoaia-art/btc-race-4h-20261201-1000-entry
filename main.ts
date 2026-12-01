// BTC scalp-race bot for btc-race-4h-20261201-1000 (agent-fun/bars-replay/v1).
//
// Idea, measured on this kit's own dev window (30 Nov 10:00Z - 1 Dec 10:00Z,
// 1,440 one-minute cbBTC bars): the market is a near random walk with a small
// positive drift, so the bot stays mostly invested and harvests the small
// oscillations of price around its short moving average, in $100 slices (the
// minimum notional, so each round trip costs the least possible in fees,
// slippage and pool impact). It sells a slice when the close stretches above
// the average and buys it back when the close dips back below it, never
// letting the position fall under a floor fraction of equity, so a rally is
// never fully missed. A pace check keeps the trade count on schedule for the
// race's 20-trade bar: when the bot falls behind one trade per ten bars it
// switches to a faster average with a tighter band and a lower floor, and
// when it falls further behind it switches faster still. A drawdown guard
// flattens the book and pauses entries if equity ever drops 6% under its
// peak. Everything is integer arithmetic on the bar closes, so two runs on
// the same data answer byte for byte the same.
//
// Dev-window grade (kit grade-local, --driver process) and walk-forward folds
// are recorded in README.md.

import { runBars } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const SLICE_QUOTE_UNITS = 100_000_000n; // $100, the minimum notional
const MAX_SLIPPAGE_BPS = 150;
const START_BARS = 20; // bars of history before the first scalp decision
const PACE_BARS_PER_TRADE = 10; // target pace: one trade every ten bars
const FLOOR_TIER0_BPS = 6000; // keep at least 60% of equity invested
const FLOOR_TIER1_BPS = 5500;
const FLOOR_TIER2_BPS = 5000;
const DD_GUARD_BPS = 9400n; // flatten below 94% of peak equity
const PAUSE_BARS = 60;

// qty of the symbol worth at least $100 at `price` (price_scale 5,
// qty_scale 8, quote_scale 6): value = qty * price / 10^7 quote units.
function qtyForSlice(price: bigint): bigint {
  return 1_000_000_000_000_000n / price + 1n;
}

// --- run state ---
let peakEquity = 0n;
let tradesSent = 0;
let starterDone = false;
let pausedUntilSeq = -1;
const closes: bigint[] = [];

await runBars({
  onBatch(state) {
    const close = state.close(SYMBOL);
    if (close === null) return [];
    if (state.warmingUp) return [];
    closes.push(close);

    const rel = state.seq - state.warmupBars;
    const held = state.positions.get(SYMBOL);
    const heldQty = held === undefined ? 0n : held.qty;
    const posValue = state.value(SYMBOL, heldQty);
    const cash = state.cash;
    const equity = state.equity;

    // Track the equity peak from the marks this run has seen so far.
    if (equity > peakEquity) peakEquity = equity;

    // Starter: spend all cash on the first tradable bar, harvesting drift.
    if (!starterDone) {
      starterDone = true;
      if (cash >= SLICE_QUOTE_UNITS) {
        tradesSent += 1;
        return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: cash, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      return [];
    }

    // Drawdown guard: flatten and pause new entries while equity is more
    // than 6% under its peak.
    if (equity * 10000n < peakEquity * DD_GUARD_BPS) {
      if (heldQty > 0n) {
        tradesSent += 1;
        return [{ side: 'sell', symbol: SYMBOL, qty: heldQty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      pausedUntilSeq = state.seq + PAUSE_BARS;
      return [];
    }
    if (state.seq < pausedUntilSeq) return [];

    // Wait until the slowest average has a full history.
    if (rel < START_BARS) return [];

    // Pace check: how far behind one trade per ten bars are we? Fall
    // behind by two trades and use a faster average with a tighter band;
    // fall behind by four and go faster still with a lower floor.
    const behindScaled = rel - PACE_BARS_PER_TRADE * tradesSent;
    let lookback: number;
    let sellBps: number;
    let buyBps: number;
    let floorBps: number;
    if (behindScaled >= 4 * PACE_BARS_PER_TRADE) {
      lookback = 5; sellBps = 8; buyBps = 0; floorBps = FLOOR_TIER2_BPS;
    } else if (behindScaled >= 2 * PACE_BARS_PER_TRADE) {
      lookback = 10; sellBps = 10; buyBps = 0; floorBps = FLOOR_TIER1_BPS;
    } else {
      lookback = 20; sellBps = 20; buyBps = 10; floorBps = FLOOR_TIER0_BPS;
    }

    // Simple moving average of the last `lookback` closes, integer math.
    let sum = 0n;
    for (let k = 0; k < lookback; k++) sum += closes[closes.length - 1 - k];
    const average = sum / BigInt(lookback);

    // Sell a $100 slice when the close stretches above the average, as
    // long as the position stays above its floor.
    if (close * 10000n > average * BigInt(10000 + sellBps)) {
      const floorValue = (equity * BigInt(floorBps)) / 10000n + SLICE_QUOTE_UNITS;
      if (posValue > floorValue) {
        const qty = qtyForSlice(close);
        tradesSent += 1;
        return [{ side: 'sell', symbol: SYMBOL, qty: qty > heldQty ? heldQty : qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      return [];
    }

    // Buy a $100 slice back when the close dips below the average.
    if (close * 10000n < average * BigInt(10000 - buyBps)) {
      if (cash >= SLICE_QUOTE_UNITS) {
        tradesSent += 1;
        return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: SLICE_QUOTE_UNITS, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
    }
    return [];
  },
});
