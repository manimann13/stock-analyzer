// Backtesting helpers. Pure functions (no DOM).
// Entries/exits happen at the close of the signal bar. No fees, slippage or taxes. Past results ≠ future results.
import { computeSeries } from './indicators.js';

// Forward returns after each pattern, grouped by pattern name.
export function eventStats(bars, events, horizons = [5, 10, 20]) {
  const map = new Map();
  for (const e of events) {
    let st = map.get(e.name);
    if (!st) { st = { name: e.name, dir: e.dir, n: 0, h: Object.fromEntries(horizons.map((h) => [h, { n: 0, sum: 0, wins: 0, abs: 0 }])) }; map.set(e.name, st); }
    st.n++;
    const base = bars[e.i].c;
    for (const h of horizons) {
      const j = e.i + h;
      if (j >= bars.length) continue;
      const ret = ((bars[j].c - base) / base) * 100;
      const x = st.h[h];
      x.n++; x.sum += ret; x.abs += Math.abs(ret);
      if ((e.dir === 'bull' && ret > 0) || (e.dir === 'bear' && ret < 0)) x.wins++;
    }
  }
  return [...map.values()];
}

export function mergeStats(lists) {
  const map = new Map();
  for (const list of lists) for (const st of list) {
    const m = map.get(st.name);
    if (!m) { map.set(st.name, JSON.parse(JSON.stringify(st))); continue; }
    m.n += st.n;
    for (const h of Object.keys(st.h)) for (const k of ['n', 'sum', 'wins', 'abs']) m.h[h][k] += st.h[h][k];
  }
  return [...map.values()];
}

export const finalize = (x) => ({ n: x.n, avg: x.n ? x.sum / x.n : null, win: x.n ? (x.wins / x.n) * 100 : null, absAvg: x.n ? x.abs / x.n : null });

// ---------------------------------------------------------------- strategies
export const STRATEGIES = {
  ema_cross: { label: 'EMA 9/21 crossover', desc: 'Buy when EMA 9 crosses above EMA 21; sell when it crosses back below.' },
  sma_cross: { label: 'SMA 50/200 (golden/death cross)', desc: 'Buy on golden cross; sell on death cross.' },
  macd_cross: { label: 'MACD signal cross', desc: 'Buy when MACD crosses above signal; sell when it crosses below.' },
  rsi_revert: { label: 'RSI mean reversion (30/70)', desc: 'Buy when RSI drops below 30; sell when it rises above 70.' },
  breakout: { label: '20-bar breakout', desc: 'Buy on a close above the prior 20-bar high; sell on a close below the prior 10-bar low.' },
  trend_rsi: { label: 'Trend + RSI pullback', desc: 'In an uptrend (price above SMA 200), buy when RSI dips below 40; sell when RSI rises above 65 or price closes below SMA 200.' },
};

export function runStrategy(bars, key, { intraday = false, gmtoffset = 0, series } = {}) {
  const s = series || computeSeries(bars, { intraday, gmtoffset });
  const c = bars.map((b) => b.c), n = bars.length;
  const up = (a, b, i) => a[i] != null && b[i] != null && a[i - 1] != null && b[i - 1] != null && a[i - 1] <= b[i - 1] && a[i] > b[i];
  const dn = (a, b, i) => up(b, a, i);
  const hh = (i, k) => { let m = -Infinity; for (let j = Math.max(0, i - k); j < i; j++) m = Math.max(m, bars[j].h); return m; };
  const ll = (i, k) => { let m = Infinity; for (let j = Math.max(0, i - k); j < i; j++) m = Math.min(m, bars[j].l); return m; };

  const rules = {
    ema_cross: { enter: (i) => up(s.ema9, s.ema21, i), exit: (i) => dn(s.ema9, s.ema21, i) },
    sma_cross: { enter: (i) => up(s.sma50, s.sma200, i), exit: (i) => dn(s.sma50, s.sma200, i) },
    macd_cross: { enter: (i) => up(s.macd, s.signal, i), exit: (i) => dn(s.macd, s.signal, i) },
    rsi_revert: { enter: (i) => s.rsi[i] != null && s.rsi[i] < 30, exit: (i) => s.rsi[i] != null && s.rsi[i] > 70 },
    breakout: { enter: (i) => i >= 21 && c[i] > hh(i, 20), exit: (i) => i >= 11 && c[i] < ll(i, 10) },
    trend_rsi: { enter: (i) => s.sma200[i] != null && c[i] > s.sma200[i] && s.rsi[i] < 40, exit: (i) => s.rsi[i] > 65 || (s.sma200[i] != null && c[i] < s.sma200[i]) },
  }[key];
  if (!rules) throw new Error('Unknown strategy');

  const start = 1;
  let inPos = false, entryI = -1, eq = 100, peak = 100, maxDD = 0, barsIn = 0;
  const trades = [], equity = [], bh = [];
  for (let i = start; i < n; i++) {
    if (inPos) { eq *= c[i] / c[i - 1]; barsIn++; }
    if (!inPos && rules.enter(i)) { inPos = true; entryI = i; }
    else if (inPos && rules.exit(i)) { inPos = false; trades.push({ entryI, exitI: i, entry: c[entryI], exit: c[i], ret: ((c[i] - c[entryI]) / c[entryI]) * 100 }); }
    peak = Math.max(peak, eq); maxDD = Math.max(maxDD, ((peak - eq) / peak) * 100);
    equity.push({ t: bars[i].t, v: eq });
    bh.push({ t: bars[i].t, v: (c[i] / c[start - 1]) * 100 });
  }
  if (inPos) trades.push({ entryI, exitI: n - 1, entry: c[entryI], exit: c[n - 1], ret: ((c[n - 1] - c[entryI]) / c[entryI]) * 100, open: true });

  let bhPeak = 0, bhDD = 0;
  for (const x of bh) { bhPeak = Math.max(bhPeak, x.v); bhDD = Math.max(bhDD, ((bhPeak - x.v) / bhPeak) * 100); }
  const closed = trades.filter((t) => !t.open);
  return {
    trades, equity, bh,
    totalRet: eq - 100,
    bhRet: (c[n - 1] / c[start - 1] - 1) * 100,
    winRate: closed.length ? (closed.filter((t) => t.ret > 0).length / closed.length) * 100 : null,
    avgTrade: trades.length ? trades.reduce((a, t) => a + t.ret, 0) / trades.length : null,
    maxDD, bhDD,
    exposure: (barsIn / Math.max(1, n - start)) * 100,
  };
}

// ---------------------------------------------------------------- comparison stats
export function returnsOf(bars) { const r = []; for (let i = 1; i < bars.length; i++) r.push(bars[i].c / bars[i - 1].c - 1); return r; }

export function correlation(a, b) {
  const n = Math.min(a.length, b.length);
  if (n < 5) return null;
  const x = a.slice(-n), y = b.slice(-n);
  const mx = x.reduce((s, v) => s + v, 0) / n, my = y.reduce((s, v) => s + v, 0) / n;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) { num += (x[i] - mx) * (y[i] - my); dx += (x[i] - mx) ** 2; dy += (y[i] - my) ** 2; }
  return dx && dy ? num / Math.sqrt(dx * dy) : null;
}

export function beta(asset, bench) {
  const n = Math.min(asset.length, bench.length);
  if (n < 5) return null;
  const x = bench.slice(-n), y = asset.slice(-n);
  const mx = x.reduce((s, v) => s + v, 0) / n, my = y.reduce((s, v) => s + v, 0) / n;
  let cov = 0, vx = 0;
  for (let i = 0; i < n; i++) { cov += (x[i] - mx) * (y[i] - my); vx += (x[i] - mx) ** 2; }
  return vx ? cov / vx : null;
}

// Align several daily bar arrays on common dates (by exchange-local day).
export function alignDaily(seriesBySym) {
  const day = (t) => Math.floor(t / 86400);
  const maps = Object.fromEntries(Object.entries(seriesBySym).map(([k, bars]) => [k, new Map(bars.map((b) => [day(b.t), b]))]));
  const keys = Object.keys(maps);
  if (!keys.length) return { days: [], bars: {} };
  const days = [...maps[keys[0]].keys()].filter((d) => keys.every((k) => maps[k].has(d))).sort((a, b) => a - b);
  return { days, bars: Object.fromEntries(keys.map((k) => [k, days.map((d) => maps[k].get(d))])) };
}

export function maxDrawdown(closes) {
  let peak = -Infinity, dd = 0;
  for (const c of closes) { peak = Math.max(peak, c); dd = Math.max(dd, ((peak - c) / peak) * 100); }
  return dd;
}
