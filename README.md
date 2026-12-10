# Ledgerlight — token launch radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/gamespan88/ledgerlight-v4-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/gamespan88/ledgerlight-v4-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

An evidence-first radar over the sealed DefiLlama snapshot: every one of the
758 protocols is accounted for, the 198 that record no token and are not
wrapped, staked, bridged, versioned or exchange-branded products are ranked
by implied launch value, and each row carries a costed farm verdict.

- **Value if it launches** — Huber regression of log market cap on size,
  no-token age and chain count over priced peers, plus a shrunk category
  offset; judged out-of-fold, placebo rejected.
- **Token odds** — logistic regression over peers that could rank or already
  record a token: no-token age with 1/2/4-year hinges, size, 7-day growth, a
  shrunk category rate, primary-chain one-hot (top 8) and a shrunk
  multi-chain rate; AUC and Brier printed out-of-fold and walk-forward.
- **Farm verdicts** — modelled drop (a labelled assumption) against fees,
  carry and hands-on time, with sensitivity tables and concrete steps.

The model lives in `dashboard/model.js` and `dashboard/farm.js`, loaded by
the page and required by `main.ts`, so the board and the screen agree.
Analytics only: no network, no wallet, no transactions. Estimates are not
financial advice and no distribution is promised.

Run it:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
