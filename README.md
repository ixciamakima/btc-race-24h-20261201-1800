# Tidepool — dip-ladder BTC bot for make.fun

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/ixciamakima/btc-race-24h-20261201-1800/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/ixciamakima/btc-race-24h-20261201-1800/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

Entry for the [btc-race-24h-20261201-1800 bounty](https://make.fun/bounty/btc-race-24h-20261201-1800):
a bot that trades Coinbase Wrapped BTC (cbBTC) against USDC, minute by minute, on
1-minute on-chain bars, starting from $1,000 of paper money. Long only, no
leverage, no shorts.

## Strategy

On the 24-hour dev window the only durable edges we could measure were (a)
buying the early dip in small tranches instead of all at once, and (b) taking a
little profit only on extreme strength. Fast trend systems (EMA cross, Donchian)
whipsawed to -$80…-$130 on the same window, so this bot deliberately does **not**
chase momentum: it accumulates patiently, rides, and exits tranches only when
RSI(14) is above 85.

- **Buy $100 tranches**, at most 10 ($1,000), at least 20 bars apart, while the
  close sits at or above SMA(60) x 0.998 (uptrend guard).
- **Dip buy:** RSI(14) below 35 lets a tranche in after only 5 bars, still only
  while the 240-bar regime is not down.
- **Regime filter:** once 240 closes exist, no new buy while the close is below
  the close 240 bars ago. Costs nothing on the dev window; on the time-reversed
  dev window it cut the loss from -$32.6 to -$21.6.
- **Sell a $120 tranche** when RSI(14) rises above 85.
- **Stop:** sell everything when the position is worth 1.5% under its cost.
- At most one order per reply; max slippage 100 bps past the close.

## Dev results (local grade, kit `grade-local --driver process`)

| Metric | Value |
|---|---|
| Net PnL (dev) | **+$32.97** (+3.30%) |
| Trades | 14 |
| Max drawdown | 1.87% |
| Fees | $0.97 |
| Net PnL at 2x fees | +$31.98 |
| Sharpe (per bar) | 0.033 |
| Rejected orders | 0 |

Buy-and-hold on the same window: +$25.26, max drawdown 1.94%. The bot beats it
by accumulating the early -1.6% dip in tranches and taking profit near the top.

Determinism verified: two independent `grade-local` runs produce identical
`result_sha256` (`9f55051e…`) and `action_log_sha256` (`594bc443…`).

## Layout

- `main.ts` — the bot (Node 22, `agent-fun/bars-replay/v1`, stdlib only).
- `vendor/makefun-bars.ts` — byte-identical copy of the kit's protocol shim.

## Run it locally

```sh
node cli/makefun.mjs grade-local --kit <kit-dir> --bot . --driver process
```

## License

MIT — see [LICENSE](LICENSE).
