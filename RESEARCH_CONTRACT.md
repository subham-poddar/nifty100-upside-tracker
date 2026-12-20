# Research contract: Nifty 100 Top 10, v2

**Status:** locked. This contract was committed before any Phase B script was written or run, and the commit timestamp is the record of that. Any change after the lock goes in section 13 (Deviations). Nothing above section 13 is edited.

## 1. Purpose

- The product shortlists the 10 Nifty 100 stocks with the highest model score, meaning the most potential to go up, and reports each pick's absolute return since entry.
- Whether the strategy works is judged against the other eligible Nifty 100 stocks over the same dates. This is a control group, not a benchmark to beat.
- Research tracker only. Not investment advice.

## 2. Data sources (official only)

- **NSE archives** (`nsearchives.nseindia.com`):
  - `sec_bhavdata_full_DDMMYYYY.csv`: daily prices and delivery data.
  - `BhavCopy_NSE_CM_0_0_0_YYYYMMDD_F_0000.csv.zip` (UDiFF): daily prices with ISINs.
  - Historical CM bhavcopy (`cmDDMMMYYYYbhav.csv.zip`): for dates before the formats above exist.
  - `CM_52_wk_High_low_DDMMYYYY.csv`: adjusted 52-week high and low, used to detect split and bonus factors.
  - `ind_close_all_DDMMYYYY.csv`: daily index closes.
- **NSE Indices** (`niftyindices.com`):
  - Constituent lists: `ind_nifty100list.csv`, `ind_niftypsubanklist.csv`, `ind_nifty_privatebanklist.csv`.
  - Index price and total-return (TRI) history.
  - Index change press releases, used to rebuild historical membership.
- No third-party data (Screener, Trendlyne, StockeZee or similar) is used anywhere in the pipeline or the public repository.
- Raw files are archived in a private repository. The public repository holds only the dashboard and derived outputs.

## 3. Universe and eligibility

- **Universe** on a formation date: the Nifty 100 constituents on that date, point in time, including ad-hoc replacements.
- **Eligible:** a constituent with a close on each of the 253 most recent NSE trading days, up to and including the formation date (252 daily returns). A price history follows the company across symbol and ISIN changes.
- **Control group:** all other eligible stocks (N − 10), never a fixed 90.
- **Index leavers:** a stock that leaves the index during a holding quarter stays in that quarter's measurement until the scheduled exit. If it is delisted or merged, its return ends at its last traded close, or converts at the official swap ratio on the effective date.

## 4. Prices and corporate actions

- Raw prices are stored unchanged. Adjusted prices are computed from raw prices and a separate factor table.
- **Split and bonus factors** come from NSE's 52-week file: the new adjusted 52-week high (or low) divided by the previous one, on a day when that high's (or low's) date is unchanged. ISIN changes in the UDiFF bhavcopy confirm splits. Each factor is dated to its ex-date, the day whose raw price gap matches it.
- Every run re-checks the last 5 trading days of 52-week files, so a factor published a day late is back-dated to its ex-date.
- **Demergers**, and any event the 52-week file doesn't adjust, are entered by hand after checking the exchange announcement.
- **Live quarantine** applies only to moves not explained by a factor or an ISIN change:
  - Raw one-day return between −8% and −15%: soft hold. The stock is left out of returns for up to 2 trading days. If no factor or ISIN change appears by T+2, it is released as a genuine move.
  - Raw one-day return worse than −15%: hard hold, until a factor appears (cleared automatically) or the move is verified by hand.
  - Checks on adjusted returns: flag any day where a factor was applied and the adjusted move exceeds ±15%, and any adjusted one-day gain above +30%.
  - A hold only delays a return. Once released, that day's return is restored in every figure.
- **Historical test periods:** events are detected from raw price gaps and ISIN changes, and each one is confirmed against the exchange announcement before any return is computed. If an event can't be resolved, that stock is excluded for the affected quarter, and the exclusion is recorded before any returns are examined.

## 5. Signals (frozen)

Notation: `C[t]` is the adjusted close on trading day `t`, and `t` is the formation date. `r[d] = ln(C[d] / C[d−1])`. `sd` is the sample standard deviation (ddof = 1).

| Signal | Definition |
|---|---|
| `MOM_12_1_VOL` | `(C[t−21] / C[t−252] − 1) / sd(r[t−251] … r[t])`: the 12-month return skipping the last 21 trading days, divided by the volatility of the 252 daily log returns ending at `t` |
| `MOM_6_1_VOL` | `(C[t−21] / C[t−126] − 1) / sd(r[t−125] … r[t])`: the same with 126 days |
| `LOW_VOL_12M` | `−sd(r[t−251] … r[t])`: higher is better; ranks are identical to inverse volatility |
| `BLEND_50_50` | `0.5 × pct(MOM_FAMILY) + 0.5 × pct(LOW_VOL_12M)`, where `MOM_FAMILY = 0.5 × pct(MOM_12_1_VOL) + 0.5 × pct(MOM_6_1_VOL)` |

- `pct(x)` is the cross-sectional percentile rank among eligible stocks on the formation date: `(rank − 1) / (N − 1)`, with rank 1 the lowest value and ties sharing their average rank.
- For every signal, a higher value is better. The Top 10 are the 10 highest scores. A tie at the cut-off is broken by symbol, alphabetically.
- No other signal or variant is tested in Phase B. Low downside volatility was dropped because its rank correlation with `LOW_VOL_12M` was 0.92 to 0.96.

## 6. Formation, holding and execution

- Signals are computed after the close on the last trading day of a month.
- Entry and exit happen at the open of the first trading day of the next month (T+1 open). The signal-day close is logged separately, to measure what the delay costs.
- **Holding period:** 3 months, the main horizon. Returns at 1 week, 1 month and 6 months are also logged.
- **Three quarterly schedules (offsets)**, named by entry month: January/April/July/October, February/May/August/November, and March/June/September/December. Each offset is tested separately.
- **Portfolio:** the Top 10, equal-weighted, and reset to equal weight at every rebalance. Phase B uses no rank buffer and no score floor; those belong to Phase C.
- **Returns** for the IC and the spread are adjusted open-to-open price returns, from the entry open to the exit open.
- **Costs:** 0.175% per side on the weight traded at each rebalance (0.35% round trip), including the trades that reset kept holdings to equal weight. For example, replacing 4 of 10 names trades 40% out and 40% in, which costs 0.40 × 0.35% = 0.14%. Only the Top 10 pays costs; the control group is not traded.

## 7. Statistics

- **Quarterly rank IC:** the Spearman correlation, across eligible stocks, between each stock's score at formation and its 3-month open-to-open return.
- Within each offset the IC series is non-overlapping. `t = mean(IC) / (sd(IC) / √n)`, with ddof = 1, tested one-sided.
- **Spread:** the mean, over quarters, of the Top 10's return after costs minus the equal-weighted return of the other eligible stocks.
- **Max drawdown:** the largest peak-to-trough fall in the strategy's daily marked-to-market value, using adjusted closes, after costs and price-only. It is compared with the largest fall of the Nifty100 Equal Weight price index over the same dates.
- **Every pass metric is the median of the three offsets.**
- **Yield-adjusted version:** a sensitivity test, never shown per stock. Each stock's quarterly return is raised by its mapped index's dividend contribution, which is the index's TRI return minus its price return, between the index closes on the entry and exit dates. If the primary index has no history for a quarter, the fallback index is used.

| NSE industry | Primary index | Fallback |
|---|---|---|
| Automobile and Auto Components | Nifty Auto | Nifty 100 |
| Capital Goods | Nifty Capital Goods | Nifty Infrastructure |
| Chemicals | Nifty Chemicals | Nifty 100 |
| Construction | Nifty Construction | Nifty Infrastructure |
| Construction Materials | Nifty Cement | Nifty Commodities |
| Consumer Durables | Nifty Consumer Durables | Nifty India Consumption |
| Consumer Services | Nifty Consumer Services | Nifty 100 |
| Fast Moving Consumer Goods | Nifty FMCG | Nifty 100 |
| Financial Services: members of NSE's PSU Bank list | Nifty PSU Bank | Nifty Bank |
| Financial Services: members of NSE's Private Bank list | Nifty Private Bank | Nifty Bank |
| Financial Services: all others | Nifty Financial Services | Nifty 100 |
| Healthcare | Nifty Healthcare Index | Nifty Pharma |
| Information Technology | Nifty IT | Nifty 100 |
| Metals & Mining | Nifty Metal | Nifty Commodities |
| Oil Gas & Consumable Fuels | Nifty Oil & Gas | Nifty Energy |
| Power | Nifty Power | Nifty Energy |
| Realty | Nifty Realty | Nifty 100 |
| Services | Nifty Transportation & Logistics | Nifty Infrastructure |
| Telecommunication | Nifty Telecommunications | Nifty Infrastructure |
| Any industry NSE adds later | Nifty 100 | — |

- Nifty NBFC and Nifty Insurance are not used, because financial stocks can't be split into those groups point in time.
- Bank-list membership comes from the archived lists. For dates before the first archived list, that first list is used.
- A bank in neither list uses Nifty Bank.

## 8. Test windows

- **Development:** quarters whose entry is on or after the first trading day of January 2019, up to the last quarter that has fully ended when Phase B runs.
- **Hold-out:** quarters whose entry is on or after the first trading day of January 2012 and whose exit is on or before the first trading day of January 2019. Prices from December 2010 onward supply the 12-month lookback. The two windows' holding periods don't overlap.
- The development window is run first and the winner is frozen. The hold-out is then run once, on the winner only. It is single-use: no other candidate is tried on it afterwards.
- If no candidate passes the development window, the hold-out is not run, and the published result is "No validated stock-selection edge found".

## 9. Pass bar (hard gates)

A candidate passes a window if all three conditions hold, each measured as the median of the three offsets:

1. One-sided IC `t ≥ 1.5`, both raw and yield-adjusted.
2. Spread `> 0` after costs, both raw and yield-adjusted.
3. Max drawdown no more than 1.25 × the Nifty100 Equal Weight price index's max drawdown over the same dates.

- **Winner:** among the candidates that pass in the development window, the one with the highest median raw IC `t`. A tie is broken by the higher median yield-adjusted IC `t`.
- The winner counts as validated only if it also passes in the hold-out. Otherwise the published result is "No validated stock-selection edge found".

## 10. Reported diagnostics (not gates)

- Mean IC.
- Hit-rate lift: the share of the Top 10 that rose, minus the share of the other eligible stocks that rose.
- Top-fifth minus bottom-fifth return spread.
- Annual turnover.
- Results for each offset, to show how much the start month matters.
- **Investability check:** net return after turnover costs and tax, against buying and holding the Nifty100 Equal Weight. Tax is 20.8% on gains held under 12 months and 13% on gains held 12 months or longer, ignoring the annual exemption.

## 11. Phases and the live record

- **Phase A** (data pipeline and dashboard): the dashboard may show a research Top 10 from `BLEND_50_50`, labelled "Unvalidated v2-alpha". Scores for all eligible stocks and all four candidates are logged daily from the first run, so each candidate builds its own live record.
- **Phase B** (validation): exactly as set out in sections 3 to 9.
- **Phase C** (portfolio construction): rank buffer, score floor and rebalance rules are tested on the Phase B winner only. Every test is logged in `research_log`. Phase C cannot rescue a candidate that failed Phase B.
- **Live model:** the validated model is versioned v2.0 and starts from a fresh Day-0. Its formations are chained into one running record.
- **Drop rule:** after 8 live non-overlapping quarters, the model is retired if both of these hold:
  - its mean quarterly rank IC, as the median of the three offsets computed from logged scores, is negative; and
  - the live Top 10 trailed the other eligible stocks after costs.
- **v1:** its picks are kept as a labelled record in `v1_record.json`. They are not part of any test.

## 12. Logs

The following logs are append-only and versioned. A correction is a new row that refers to the row it corrects.

- `daily_prices`
- `corp_actions`
- `universe_snapshots`
- `scores`: all eligible stocks, all four candidates
- `picks`
- `market`
- `runs`
- `model_changes`
- `research_log`: every test run, including failed ones

## 13. Deviations

Any departure from this contract is recorded here with the date, the reason, and whether any Phase B result had been seen at the time.

None yet.
