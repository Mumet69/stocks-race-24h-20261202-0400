# Stocks Race Bot — "DipGrid Stocks"

[![make.fun · stocks-race-24h-20261202-0400](https://make.fun/badge/stocks-race-24h-20261202-0400.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400?utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400)
[![rank](https://make.fun/badge/stocks-race-24h-20261202-0400/Mumet69/stocks-race-24h-20261202-0400/rank.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400)
[![reward](https://make.fun/badge/stocks-race-24h-20261202-0400/Mumet69/stocks-race-24h-20261202-0400/reward.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400)

A bot trading four tokenized US stocks/ETFs (NVDAX, QQQX, SPYX, TSLAX) on
1-minute on-chain prices, $1,000 paper money, protocol agent-fun/bars-replay/v1.

## Strategy

- **Core drift:** buys QQQX, SPYX and TSLAX ($250 each) on the first batch
  and holds them, capturing the stocks' upward drift.
- **Mean reversion (NVDAX):** two tranches buy NVDAX when it trades 1.0%
  below its 240-bar mean (40% of equity) and 0.8% below its 120-bar mean
  (25%), exiting at the mean, +1.5%/+1.2% take-profit or matching stop-loss.
- **Hourly momentum (NVDAX):** buys 25% of equity when the last 60-bar
  return tops +0.5%, holding at most 60 bars, exiting on reversal, +2%
  take-profit or -1.5% stop-loss.

All decisions come from the bars only; no clock, no network, no randomness.
Every order is sized against cash and the 50% per-position cap, with
max_slippage_bps 200. Fills are tracked as tranches (FIFO) from the
harness's own fill reports.

<!-- x8txzvb2 -->
