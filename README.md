# Stock Analyzer

**An installable iPhone + desktop web app that detects technical patterns across five timeframes, backtests them without look-ahead bias, and tracks a portfolio. It has zero runtime dependencies and runs on free infrastructure.**

**Live demo → [stock-analyzer-blush-ten.vercel.app](https://stock-analyzer-blush-ten.vercel.app)** · open it in Safari on an iPhone and tap *Share → Add to Home Screen* to install it like a native app.

<p align="center">
  <img src="docs/screenshots/desktop-chart.png" alt="Desktop chart view with indicators, detected patterns and trendlines" width="100%">
</p>
<p align="center">
  <img src="docs/screenshots/mobile-watchlist.png" alt="iPhone watchlist" width="32%">
  <img src="docs/screenshots/mobile-chart.png" alt="iPhone chart" width="32%">
</p>

---

## What it does

| | |
|---|---|
| **Watchlists** | Multiple named lists. Add tickers by symbol or company name (“taiwan semi” → TSM) or paste dozens at once. Shows live price, day change, sparkline, pre-market/after-hours price, and a signal score. |
| **Charts** | Candles, volume, EMA 9/21, SMA 50/200, Bollinger Bands, VWAP, RSI, MACD, auto support/resistance, Fibonacci levels, auto-drawn trendlines, and price lines you tap onto the chart (each can trigger an alert). Timeframes: 1m / 5m / 15m / 1H / 1D. |
| **Pattern engine** | About 30 signals: candlestick patterns, EMA/MACD/golden crosses, breakouts, gaps, RSI & MACD divergences, double tops/bottoms, head & shoulders, and triangle/wedge/channel formations. They combine into a transparent −100…+100 score, with a plain-English summary and every rule's weight shown. |
| **Scanner** | Every ticker × every timeframe in one sortable, filterable grid, plus a feed of patterns that just confirmed. |
| **Backtest lab** | Win rate and average move N bars after each pattern across a whole watchlist (up to 10 years of daily data). A strategy tester compares 6 rule sets against buy-and-hold: equity curve, drawdown, trades. |
| **Portfolio** | Buy/sell log with average-cost accounting, realized and unrealized P/L, allocation vs. your own targets, and a look-through view of the stocks you own *inside* your ETFs. |
| **Compare & ETF overlap** | Normalized performance (1M–10Y), volatility, max drawdown, beta, a correlation matrix, and side-by-side ETF holdings with overlap %. |
| **Research** | Fundamentals, next earnings date and estimates, news headlines, and a per-ticker journal. |
| **Alerts** | Price, % move, RSI, score, volume spike, or a specific pattern on a chosen timeframe. Shows an in-app banner plus a system notification (iOS 16.4+ home-screen apps). |

<p align="center">
  <img src="docs/screenshots/desktop-scanner.png" alt="Multi-timeframe scanner" width="49%">
  <img src="docs/screenshots/desktop-compare.png" alt="Compare view with performance chart and risk stats" width="49%">
</p>

## Architecture

```mermaid
flowchart LR
  subgraph Client["Browser / iPhone PWA (vanilla ES modules)"]
    UI["Views<br/>watchlist · chart · scanner<br/>portfolio · alerts · more"]
    ENG["indicators.js<br/>pattern + scoring engine"]
    BT["backtest.js<br/>forward returns · strategies · stats"]
    ST[("localStorage<br/>lists · trades · alerts · notes")]
    SW["Service worker<br/>offline app shell"]
    UI --> ENG --> BT
    UI <--> ST
  end
  subgraph Edge["Vercel serverless functions (/api)"]
    CH["chart"]; QU["quotes"]; SE["search + news"]; PR["profile"]
  end
  Y["Yahoo Finance<br/>public endpoints"]
  UI -- "fetch + in-memory TTL cache" --> Edge
  Edge -- "CDN cached (s-maxage)" --> Y
```

- **The server stays thin.** The `/api` functions only proxy and normalize data: they validate input, strip the response down to compact bars, handle Yahoo's cookie/crumb handshake, and set CDN cache headers. All analysis runs in the browser, so the serverless functions stay fast and free.
- **The engine is pure.** `indicators.js` and `backtest.js` are pure functions with no DOM. The same code runs in the browser and in the Node test suite.
- **No build step, no runtime dependencies.** The app is native ES modules plus one CDN script (TradingView Lightweight Charts). Local dev is a ~40-line Node server that mimics Vercel's routing.

## Engineering highlights

- **Backtests can't see the future.** Every pattern is placed on the bar where it was *confirmed* (e.g. a pivot needs *k* bars after it, so a double top only fires when the neckline breaks). The test suite re-runs detection on truncated history and asserts the events are identical to the full-history run.
- **Honest data labelling.** Every chart shows its source and an "as of" timestamp. Extended-hours candles are visually faded, and placeholder zero-volume bars are excluded from volume stats.
- **Mobile-first, but a real desktop app too.** The layout is a single-column iPhone UI with safe-area insets and a bottom tab bar. At ≥900px it switches to a sidebar + main pane. Charts handle touch without hijacking page scroll, and it supports dark/light mode.
- **Resilient data layer.** Requests are de-duplicated and cached per timeframe (TTLs from 20s to 5 min), with a bounded-concurrency pool for scans and host fallback on the API side. Errors are surfaced per ticker instead of breaking the page.
- **Data safety.** A versioned backup format moves your data between devices. Settings added in newer versions get merged in on load. "Erase all" guards against the page-unload save writing data back.
- **Security basics.** Symbols are whitelisted by regex on both client and server. All user and remote text is HTML-escaped. External links use `rel="noopener noreferrer"`. No secrets exist anywhere in the project.

## Tech stack

JavaScript (ES2022 modules) · HTML/CSS · [TradingView Lightweight Charts](https://github.com/tradingview/lightweight-charts) · Vercel serverless functions (Node) · Service Worker / Web App Manifest · Web Notifications API · Chrome DevTools Protocol (screenshot script)

## Run it locally

Requires Node 18+. There's nothing to install.

```bash
npm start        # http://localhost:3000
```

```bash
npm test         # live tests for every API route + indicator, pattern and backtest engines (incl. no-lookahead check)
```

```bash
npm run screenshots   # regenerates docs/screenshots (needs the dev server running and Google Chrome)
```

## Deploy your own (free)

```bash
npx vercel --prod
```

No environment variables or API keys are required.

## Project structure

```
api/                     serverless functions: chart, quotes, search/news, profile (+ shared Yahoo client)
public/js/indicators.js  indicators, pattern detection, formations, Fibonacci, scoring, plain-English summary
public/js/backtest.js    pattern forward-returns, strategy backtester, correlation/beta/drawdown
public/js/core.js        app state, persistence, cached data access, shared UI helpers
public/js/views/         watchlist, chart, scanner, portfolio, alerts, more (compare/backtest/overlap/journal/settings)
public/sw.js             offline app shell (market data is never cached)
dev-server.mjs           zero-dependency local server that mimics Vercel
test/smoke.mjs           end-to-end tests against live data
scripts/                 screenshot capture (CDP) and icon generation
```

## Roadmap

- Background alerts via a scheduled job + Web Push
- Optional cloud sync (Supabase) instead of manual backup/restore
- LLM-written chart commentary layered on top of the rules-based summary

## Disclaimer

Educational project. Signals are rules-based technical analysis that describe past price action. They are not predictions or financial advice. Market data comes from free, unofficial sources and may be delayed.

## License

MIT
