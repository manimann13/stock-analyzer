# MarketPilot AI

**An installable iPhone + desktop stock-research app. It combines technical analysis, price action, options, analyst and ownership data, news and market breadth into explainable BUY / WAIT / SELL assessments, with a risk manager that can veto a trade and manual approval required for every one. It has zero runtime dependencies and runs on free infrastructure.**

**Live demo → [stock-analyzer-blush-ten.vercel.app](https://stock-analyzer-blush-ten.vercel.app)** · open it in Safari on an iPhone and tap *Share → Add to Home Screen* to install it like a native app.

<p align="center">
  <img src="docs/screenshots/desktop-chart.png" alt="Desktop chart with zones, liquidity sweeps, structure breaks and indicator panes" width="100%">
</p>
<p align="center">
  <img src="docs/screenshots/mobile-chart.png" alt="iPhone chart" width="24%">
  <img src="docs/screenshots/mobile-verdict.png" alt="MarketPilot verdict with category breakdown" width="24%">
  <img src="docs/screenshots/mobile-options.png" alt="Options call/put bars and strike ladder" width="24%">
  <img src="docs/screenshots/mobile-watchlist.png" alt="iPhone watchlist" width="24%">
</p>

---

## What it does

| | |
|---|---|
| **MarketPilot verdict** | A configurable **100-point setup-quality score**, with direction computed separately, across 10 evidence categories: trend, structure, zones/sweeps, order flow, volume, options, news/analysts, fundamentals, macro and R:R. It produces STRONG BUY / BUY / WAIT / SELL / STRONG SELL. Missing data lowers coverage instead of being guessed, and the score is never presented as a probability. |
| **Analyst panel** | Rule-based Technical, Price-action, Volume, Order-flow, Options, News, Fundamental, Macro and Quant analysts. A Bull and a Bear researcher argue both sides, a **Risk Manager can veto** on poor R:R, low liquidity, stale data or low coverage, and a Final Decision closes it out. Correlated indicators share one weight bucket so they can't be counted twice. |
| **Pro Scalper** | An original scalping checklist: VWAP, EMA 9/21/50, RSI, MACD, ATR, relative volume ≥1.5×, the higher-timeframe trend, price action, and sweep/absorption confirmation. It outputs an entry range, stop, TP1–TP3, ATR trailing stop, R:R, invalidation, position size, a copyable broker-style order ticket, and one-tap paper trades or alerts. |
| **Price action engine** | HH/HL/LH/LL swings, **BOS / CHoCH / MSS**, premium/discount, PDH/PDL, premarket H/L, opening range, weekly/monthly levels, Fibonacci retracements and extensions, volume profile (POC/VAH/VAL), and anchored VWAP. |
| **Smart-money concepts** | **Supply/demand zones** (RBR/DBR/RBD/DBD, fresh vs tested, strength 0–100), order blocks and breakers, **fair value gaps**, **liquidity sweeps** (equal highs/lows, PDH/PDL; confirmed vs potential), and **absorption bubbles** sized by strength. All are drawn on the chart and clearly labelled as OHLCV estimates. |
| **Charts** | 10 timeframes: 1m, 3m, 5m, 15m, 30m, 1H, 4H, 1D, 1W, 1M. Overlays include EMA 9/20/21/50/100/200, SMA 20/50/100/200, Bollinger, Keltner and VWAP. Two selectable lower panes from RSI, MACD, Stochastic, Stoch RSI, ADX ±DI, OBV, MFI, ROC, A/D and RVOL. There are 25+ candlestick and chart patterns, plus divergences, and a multi-timeframe strip that flags short- vs long-term conflicts. |
| **Options** | Expiration picker, **green/red call-vs-put bars** (volume and open interest with %, contracts and timestamp), put/call ratios, ATM IV vs historical vol, expected move, max pain, put/call skew, an open-interest strike ladder, estimated gamma exposure, and unusual-activity detection. |
| **Analysts & ownership** | Consensus and price-target range, every recent upgrade/downgrade with firm and prior → new target, insider (Form 4) and institutional (13F) activity, short interest with days to cover and a squeeze flag, earnings surprises, and valuation (P/E, PEG, P/S, EV/EBITDA, margins, FCF, debt). Reporting delays are shown. |
| **Market overview** | Indices, VIX, Treasury yields and the curve, dollar, oil and gold. A **macro dashboard from FRED** with no key needed: 2-yr and 10-yr yields, the 10y−2y curve, Fed funds, CPI, core PCE, PPI, unemployment, payrolls, jobless claims, retail sales, sentiment and GDP. Sector heatmap with 1-month relative strength vs SPY and a risk-on/off tilt. **Breadth** across 100 large caps (A/D, % above 50/200-day, new highs/lows, narrow-leadership detection). A market-mood composite, plus movers (gainers, losers, most active, small caps, pre-market, after-hours). |
| **Market-wide scanner** | Pulls candidates from 7 market screens plus your watchlist and runs the full engine on each. It tags breakouts, reversals, momentum, gaps, golden/death-cross candidates, sweeps, absorption, Pro Scalper signals, short-squeeze candidates and high relative strength, then ranks by quality × liquidity × data coverage. |
| **Backtesting** | Pattern forward-returns across a whole watchlist (up to 10 years) and 7 strategies including the Pro Scalper. Metrics: return, win rate, avg win/loss, **profit factor, expectancy, Sharpe, Sortino**, max drawdown, holding time, transaction costs, an **in-sample vs out-of-sample** split, and a buy-and-hold benchmark. |
| **Risk & paper trading** | Account size and risk %, position sizing capped by max exposure, max daily loss, sector-concentration checks, and a minimum R:R filter. Paper trades manage the stop, three targets, move-to-breakeven and an ATR trailing stop automatically. |
| **Everything else** | Multiple watchlists, add tickers by company name or in bulk, ticker verification (invalid, ambiguous share classes, foreign listings), a portfolio with ETF look-through, compare/correlation, ETF overlap, 20 alert types, a daily market report (export to Markdown or print), a configurable refresh timer with a live status bar, backup/restore, and dark/light mode. |

<p align="center">
  <img src="docs/screenshots/desktop-market.png" alt="Market overview: indices, mood, rates, sector rotation" width="49%">
  <img src="docs/screenshots/desktop-compare.png" alt="Compare view with performance chart and risk stats" width="49%">
</p>

## Architecture

```mermaid
flowchart LR
  subgraph Client["Browser / iPhone PWA — vanilla ES modules"]
    UI["Views: watchlist · chart report · market · scanner · portfolio · alerts · more"]
    subgraph Engines["Pure analysis engines (shared with Node tests)"]
      IND["indicators + ta-extra"]
      STR["structure: BOS/CHoCH, zones, OB, FVG, sweeps, absorption"]
      SIG["signal: 100-pt score, agents, risk manager"]
      SCL["scalper"]; OPT["options-math"]; BT["backtest"]
    end
    ST[("localStorage")]
    UI --> Engines
    UI <--> ST
  end
  subgraph API["Vercel serverless /api (thin proxy)"]
    CH["chart"]; QU["quotes"]; SE["search+news"]; PR["profile"]; OP["options"]; RS["research"]; SC["screener"]
  end
  Y["Yahoo Finance public endpoints"]
  UI -- "fetch + TTL cache" --> API -- "CDN-cached" --> Y
```

- **Thin server, smart client.** The `/api` functions only validate input, normalize data, resample bars into 3-minute and 4-hour candles, handle Yahoo's cookie/crumb handshake and set CDN cache headers. Every analysis runs in the browser, so the free serverless tier is never the bottleneck. The deep analysis of a 2,000-bar chart takes under 10 ms.
- **Pure, tested engines.** The indicator, structure, signal, scalper, options and backtest modules have no DOM access, so the same code runs in the app and in the Node test suite.
- **No build step, no runtime dependencies.** The app is native ES modules plus one CDN script (TradingView Lightweight Charts). A custom overlay layer draws zones and absorption bubbles using the chart's logical coordinates, so they stay attached to the candles while you pan and zoom.

## Engineering highlights

- **No look-ahead bias.** Every pattern and structure event is placed on the bar where it was *confirmed*. The test suite re-runs detection on truncated history and asserts the results are identical to the full-history run.
- **Honest by construction.** Missing data reduces confidence instead of being invented, and the tests check that absent options data stays "unavailable". Estimates (absorption, volume profile, gamma exposure) are labelled as such. Filing delays for insiders, 13F and short interest are shown, and delayed quotes are never called real-time.
- **The risk manager can say no.** Poor R:R, illiquid names, stale quotes and low data coverage force WAIT. A test asserts the veto.
- **Realistic backtests.** Costs and slippage are charged per side, stop-first fills apply when a bar hits both stop and target, the out-of-sample split uses fixed (unoptimized) rules, and results are benchmarked against buy-and-hold.
- **Mobile-first, but a real desktop app too.** Safe-area insets, a bottom tab bar, and charts that don't hijack page scroll. At ≥900 px it switches to a sidebar layout. Dark and light modes are supported.
- **Security.** A strict Content-Security-Policy, clickjacking, MIME-sniffing and HSTS headers, Subresource Integrity on the only third-party script, and http(s)-only links from remote data. The `/api` endpoints only answer the app's own pages and are rate-limited per visitor. Every API parameter is whitelisted or clamped, all text is HTML-escaped, and backup imports are type-checked. There are no secrets in the repo, and no brokerage integration or order execution exists.

## Run it locally

Requires Node 18+. There's nothing to install.

```bash
npm start            # http://localhost:3000
```

```bash
npm test             # live tests: every API route + all engines (structure, sweeps, scoring, risk veto, options, no-lookahead…)
```

```bash
npm run screenshots  # regenerate docs/screenshots (dev server running + Google Chrome)
```

## Deploy your own (free)

```bash
npx vercel --prod
```

No environment variables are needed for the free feature set.

## Data sources & limitations

| Works free now | Estimated (labelled in-app) | Needs a key/account | Needs paid data |
|---|---|---|---|
| Prices 1m–1M, pre/after-hours, options chains, analyst actions, insiders/13F/short interest, fundamentals, news, screeners, FRED macro series | Absorption, volume profile, gamma exposure, supply/demand zones, mood composite | FRED key (economic release calendar), Anthropic (LLM analysis), Supabase/Neon (sync, IV rank, closed-app push), Alpaca (real-time quotes) | Tick-level order flow (delta, CVD, icebergs), real-time options flow and block/dark-pool prints, whole-market real-time analyst feed |

## Project structure

```
api/                       serverless proxy: chart (10 timeframes, resampling), quotes, search/news, profile, options, research, screener, macro (FRED)
public/js/indicators.js    core indicators, 25+ patterns, divergences, formations, Fibonacci, momentum score, summary
public/js/ta-extra.js      EMA/SMA sets, Stochastic, Stoch RSI, ADX, ROC, Keltner, OBV, MFI, A/D, RVOL, anchored VWAP, volume profile
public/js/structure.js     market structure, session/period levels, supply/demand, order blocks, FVG, liquidity sweeps, absorption
public/js/signal.js        100-point score, rule-based analyst agents, risk manager, trading-style horizons
public/js/scalper.js       Pro Scalper rules, levels and WAIT reasons
public/js/options-math.js  put/call, max pain, expected move, Black-Scholes gamma exposure, unusual activity
public/js/backtest.js      pattern stats, strategies, PF/Sharpe/Sortino/expectancy, costs, IS/OOS split
public/js/views/           watchlist, chart + report cards, market, scanner, portfolio + paper/risk, alerts, more pages
test/smoke.mjs             end-to-end tests against live data
```

## Disclaimer

Educational project. MarketPilot describes evidence from past price action and public data; it does not predict prices, give financial advice, or place orders. Market data comes from free, unofficial sources and may be delayed.

## License

MIT
