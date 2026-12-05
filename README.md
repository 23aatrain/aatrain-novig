# AAtrain Sports · Novig edition

A copy of [AAtrain Sports](https://23aatrain.github.io/prop-card/) where Novig is the only sportsbook:
https://23aatrain.github.io/aatrain-novig/

- `novig-only.js` (first script on every page): data loads live from prop-card; bet sheets keep Novig rows only;
  sportsbook odds are replaced with Novig's prices; Kalshi and Polymarket are removed; the NFL pre-game board is priced at Novig only.
- `tools/build_novig.py` copies prop-card's pages and applies the per-page Novig changes. `.github/workflows/sync.yml` runs it every 3 hours.
- Not copied: prop-card's workflows (alerts, model runs) and the golf DFS tracker.
