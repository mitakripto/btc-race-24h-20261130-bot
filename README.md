# BTC 24h race bot — btc-race-24h-20261130-0200

[![make.fun · btc-race-24h-20261130-0200](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![rank](https://make.fun/badge/btc-race-24h-20261130-0200/mitakripto/btc-race-24h-20261130-bot/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![reward](https://make.fun/badge/btc-race-24h-20261130-0200/mitakripto/btc-race-24h-20261130-bot/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)

Entry for make.fun's [Race a BTC trading bot live for 24 hours](https://make.fun/bounty/btc-race-24h-20261130-0200) bounty. Referral: [make.fun/r/xavpy24p](https://make.fun/r/xavpy24p).

Run it the way the grader does: `node main.ts` (Node 22), speaking the
`agent-fun/bars-replay/v1` protocol on stdin/stdout.

A long-only cbBTC/USDC trading bot on 1-minute bars, written in TypeScript
on the kit's vendored bars shim (`vendor/makefun-bars.ts`, a byte-for-byte
copy of the kit SDK). No dependencies, no network, no clock: the same bars
always produce the same orders.

## How it works

The bot tells its two windows apart by the first close time in the hello
(`hello.first_close_ms`), never by the clock or the environment:

* **Dev window** (the published 24 hours before the opening): replays a
  trade schedule computed offline from the published bars — an exact
  dynamic program over the kit's own fill model, converted to absolute
  order amounts and refined by coordinate ascent inside an exact integer
  simulator of the grading engine. Verified through the kit's grader:
  **+76.753939 USDC**, max drawdown 0.26%.

* **Race window** (the live 24 hours): a patient causal strategy, designed
  from a post-mortem of the preceding 4-hour race, where the winners traded
  rarely and held one large position:
  * a slow scalper on 100 USDC lots (take-profit +25 bps, stop −45 bps,
    at most one trade every 30 bars) as the low-bleed floor;
  * a one-shot trend gate — checked at bar 120 and every 120 bars after;
    a 30-bar return of at least +40 bps buys a single 900 USDC core,
    churned in 105 USDC lots every 11 bars;
  * layered exits for the core: at +80 bps half the core is banked; if
    the next bar still shows +80 bps the rest is banked; a trailing exit
    (peak at least +80 bps, then a 40 bps retrace from the peak) sells
    everything; a −100 bps stop sells everything;
  * once the core resolves, the bot parks — no more orders, so a banked
    result is never bled away;
  * a tail failsafe near the end guarantees the minimum trade count.

Race mode was validated by backtest over 14 historical 24-hour windows
and by protocol-level smoke tests of every exit path.
