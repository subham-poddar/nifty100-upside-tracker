# Nifty 100 Top 10 tracker

**Dashboard:** https://subham-poddar.github.io/nifty100-upside-tracker/

**Status:** v2-alpha, unvalidated. A research tracker, not investment advice.

- It picks the 10 Nifty 100 stocks with the highest model score (half momentum, half low volatility) and records how much each has risen or fallen since it entered the list.
- The first Top 10 was ranked at the close of 18 Dec 2026 and bought at the open of 21 Dec 2026. After that the list is reviewed after the last trading day of March, June, September and December. A stock that stays at a review keeps its original entry date.
- The Top 10 is judged against the other eligible Nifty 100 stocks over the same dates.
- Data: official NSE and NSE Indices files only.
- `RESEARCH_CONTRACT.md` fixes the test rules before any test is run.
- `v1_record.json` keeps the v1 Top 10 frozen on 16 Dec 2026, for the record.

## Files

- `index.html`, `app.js`, `style.css`: the dashboard. Plain HTML and JavaScript with no outside code.
- `data/`: written automatically after each trading day by a private data pipeline. Don't edit it by hand.
  - `latest.json` and `history.json`: what the dashboard shows.
  - `picks.csv`: each period's Top 10, with the signal-day close and the entry open.
  - `scores.csv`: every member's four signals and ranks, every trading day.
  - `tracking.csv`: every trading day, each pick's return since this period's entry and since it entered the Top 10, and each other eligible stock's return.
  - `model_changes.csv` and `research_log.csv`: model versions and research tests.
- The CSV logs are append-only. A correction is a new row whose `corrects` column holds the row it replaces.
