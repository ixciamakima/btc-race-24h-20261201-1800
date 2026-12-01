// Dip-ladder bot for btc-race-24h-20261201-1800 ("Tidepool").
//
// Idea: on 1-minute cbBTC bars the only durable edges we could measure on the dev
// window were (a) buying the early dip in small tranches instead of all at once
// and (b) taking a little profit only on extreme strength, while a tight
// aggregate stop plus a 240-bar regime filter keeps a downtrend from bleeding
// the account. Fast trend systems (EMA cross, Donchian) whipsawed to -$80..-$130
// on the same window, so this bot deliberately does NOT chase momentum: it
// accumulates patiently, rides, and exits tranches only when RSI(14) is above 85.
//
// Rules, all decided on a bar's close and filled at the next bar's open:
//   - Buy $100 tranches, at most 10 ($1,000), at least 20 bars apart, while the
//     close sits at or above SMA(60) x 0.998 (uptrend guard).
//   - Dip buy: RSI(14) below 35 lets a tranche in after only 5 bars, still only
//     while the 240-bar regime is not down.
//   - Regime filter: once 240 closes exist, no new buy while the close is below
//     the close 240 bars ago. (Costs nothing on the dev window; on the
//     time-reversed dev window it cut the loss from -$32.6 to -$21.6.)
//   - Sell a $120 tranche when RSI(14) rises above 85.
//   - Stop: sell everything when the position is worth 1.5% under its cost.
//   - At most one order per reply; max slippage 100 bps (1%) past the close.
//
// Deterministic: no clock, no network, no environment, no randomness. Every
// decision is a pure function of the closes seen so far plus the account the
// harness reports, so two runs on the same bars send the same orders.

import { runBars, type BarsState, type Batch, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
/** One accumulation tranche: $100 in micro-USDC. */
const TRANCHE = 100_000_000n;
/** One profit-taking tranche: $120 in micro-USDC. */
const EXIT_USD = 120_000_000n;
/** Bars between two guard buys. */
const SPACING = 20;
/** Bars between two dip buys. */
const DIP_SPACING = 5;
/** Most tranches held at once (10 x $100 = the whole $1,000). */
const MAX_TRANCHES = 10;
const RSI_SPAN = 14;
const RSI_DIP = 35;
const RSI_EXIT = 85;
const SMA_N = 60;
/** Uptrend guard: close at or above SMA(60) x 0.998 (same float64 op as the lab). */
const GUARD_FACTOR = 0.998;
/** Sell everything when the position is worth 1.5% under its cost. */
const STOP_BPS = 150;
/** Regime window: no new buy while below the close this many bars ago. */
const REGIME_N = 240;
const MAX_SLIPPAGE_BPS = 100;

const closes: number[] = [];
let lastBuy = -1_000_000_000;

/** Wilder RSI(14) over the closes so far; null until 15 closes exist. */
function rsi(): number | null {
  if (closes.length <= RSI_SPAN) return null;
  const changes: number[] = [];
  for (let j = 1; j < closes.length; j++) changes.push(closes[j] - closes[j - 1]);
  let gain = 0;
  let loss = 0;
  for (let k = 0; k < RSI_SPAN; k++) {
    if (changes[k] > 0) gain += changes[k];
    else loss += -changes[k];
  }
  gain /= RSI_SPAN;
  loss /= RSI_SPAN;
  for (let k = RSI_SPAN; k < changes.length; k++) {
    const up = Math.max(changes[k], 0);
    const down = Math.max(-changes[k], 0);
    gain = (gain * (RSI_SPAN - 1) + up) / RSI_SPAN;
    loss = (loss * (RSI_SPAN - 1) + down) / RSI_SPAN;
  }
  return gain + loss === 0 ? 50 : (100 * gain) / (gain + loss);
}

/** Mean of the last n closes; null until n closes exist. */
function sma(n: number): number | null {
  if (closes.length < n) return null;
  let sum = 0;
  for (let j = closes.length - n; j < closes.length; j++) sum += closes[j];
  return sum / n;
}

/** True once 240 closes exist and the close is at or above the close 240 bars ago. */
function regimeUp(): boolean {
  if (closes.length <= REGIME_N) return true;
  return closes[closes.length - 1] >= closes[closes.length - 1 - REGIME_N];
}

await runBars({
  onBatch(state: BarsState, batch: Batch) {
    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar === undefined) return [];
    closes.push(Number(bar.c));
    if (state.warmingUp) return [];
    const i = closes.length - 1;
    const px = closes[i];
    const held = state.positions.get(SYMBOL);
    const qty = held === undefined ? 0n : held.qty;
    const cost = held === undefined ? 0n : held.cost;
    const r = rsi();
    const minNotional = BigInt(state.hello.fees.min_notional_quote_units);

    const sellAll = (): SellInput[] => [{ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];

    // --- exits (holding) ---
    if (qty > 0n && cost > 0n) {
      const value = state.value(SYMBOL, qty);
      if (value * 10_000n <= cost * BigInt(10_000 - STOP_BPS)) return sellAll();
    }
    if (qty > 0n && r !== null && r > RSI_EXIT) {
      let q = (EXIT_USD * 10_000_000n + BigInt(px) - 1n) / BigInt(px);
      if (q > qty) q = qty;
      if (q === qty || state.value(SYMBOL, q) >= minNotional) {
        return [{ side: 'sell', symbol: SYMBOL, qty: q, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
    }

    // --- entries ---
    const tranches = cost / TRANCHE;
    if (state.cash >= TRANCHE && tranches < BigInt(MAX_TRANCHES)) {
      let guardOk = true;
      const s = sma(SMA_N);
      if (s !== null) guardOk = px >= s * GUARD_FACTOR;
      if (closes.length > REGIME_N) guardOk = guardOk && regimeUp();
      if (guardOk && i - lastBuy >= SPACING) {
        lastBuy = i;
        return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: TRANCHE, max_slippage_bps: MAX_SLIPPAGE_BPS } satisfies BuyInput];
      }
      if (r !== null && r < RSI_DIP && i - lastBuy >= DIP_SPACING && regimeUp()) {
        lastBuy = i;
        return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: TRANCHE, max_slippage_bps: MAX_SLIPPAGE_BPS } satisfies BuyInput];
      }
    }
    return [];
  },
});
