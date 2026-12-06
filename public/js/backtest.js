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
  pro_scalper: { label: 'MarketPilot Pro Scalper (long)', desc: 'Buy when price is above VWAP (EMA 50 on daily+), EMA 9 > EMA 21, RSI 50–75, MACD > 0, relative volume ≥ 1.5× and the bar closes above the prior high. Stop below the 5-bar low (0.5–2 ATR), target 2R, or exit when EMA 9 crosses below EMA 21.' },
};

const annualize = (r, ppy) => {
  if (r.length < 2) return { sharpe: null, sortino: null };
  const m = r.reduce((a, x) => a + x, 0) / r.length;
  const sd = Math.sqrt(r.reduce((a, x) => a + (x - m) ** 2, 0) / (r.length - 1));
  const dn = r.filter((x) => x < 0);
  const dd = Math.sqrt(dn.reduce((a, x) => a + x * x, 0) / Math.max(1, r.length));
  return { sharpe: sd ? (m / sd) * Math.sqrt(ppy) : null, sortino: dd ? (m / dd) * Math.sqrt(ppy) : null };
};

export function tradeMetrics(trades, barRets, ppy = 252) {
  const closed = trades.filter((t) => !t.open);
  const wins = closed.filter((t) => t.ret > 0), losses = closed.filter((t) => t.ret <= 0);
  const gw = wins.reduce((a, t) => a + t.ret, 0), gl = -losses.reduce((a, t) => a + t.ret, 0);
  let eq = 1, peak = 1, dd = 0;
  for (const r of barRets) { eq *= 1 + r; peak = Math.max(peak, eq); dd = Math.max(dd, (peak - eq) / peak); }
  return {
    count: trades.length,
    totalRet: (eq - 1) * 100,
    winRate: closed.length ? (wins.length / closed.length) * 100 : null,
    avgWin: wins.length ? gw / wins.length : null,
    avgLoss: losses.length ? -gl / losses.length : null,
    profitFactor: gl ? gw / gl : wins.length ? Infinity : null,
    expectancy: closed.length ? closed.reduce((a, t) => a + t.ret, 0) / closed.length : null,
    avgHold: trades.length ? trades.reduce((a, t) => a + (t.exitI - t.entryI), 0) / trades.length : null,
    maxDD: dd * 100,
    ...annualize(barRets, ppy),
  };
}

// Long-only backtest. Fills at the close of the signal bar; costBps is charged on entry AND exit
// (commission + slippage). Bracket strategies exit at the stop first if a bar touches both stop and target.
export function runStrategy(bars, key, { intraday = false, gmtoffset = 0, series, costBps = 5, split = 0.7, ppy = 252 } = {}) {
  const s = series || computeSeries(bars, { intraday, gmtoffset });
  const c = bars.map((b) => b.c), n = bars.length, cost = costBps / 10000;
  const up = (a, b, i) => a[i] != null && b[i] != null && a[i - 1] != null && b[i - 1] != null && a[i - 1] <= b[i - 1] && a[i] > b[i];
  const dn = (a, b, i) => up(b, a, i);
  const hh = (i, k) => { let m = -Infinity; for (let j = Math.max(0, i - k); j < i; j++) m = Math.max(m, bars[j].h); return m; };
  const ll = (i, k) => { let m = Infinity; for (let j = Math.max(0, i - k); j < i; j++) m = Math.min(m, bars[j].l); return m; };
  let ema50 = null, rvolA = null;
  if (key === 'pro_scalper') {
    const k = 2 / 51; ema50 = []; let e = null;
    c.forEach((x, i) => { e = i < 49 ? null : e == null ? c.slice(0, 50).reduce((a, y) => a + y, 0) / 50 : x * k + e * (1 - k); ema50.push(e); });
    rvolA = bars.map((b, i) => { if (i < 20) return null; let t = 0; for (let j = i - 20; j < i; j++) t += bars[j].v; return t ? b.v / (t / 20) : null; });
  }

  const rules = {
    ema_cross: { enter: (i) => up(s.ema9, s.ema21, i), exit: (i) => dn(s.ema9, s.ema21, i) },
    sma_cross: { enter: (i) => up(s.sma50, s.sma200, i), exit: (i) => dn(s.sma50, s.sma200, i) },
    macd_cross: { enter: (i) => up(s.macd, s.signal, i), exit: (i) => dn(s.macd, s.signal, i) },
    rsi_revert: { enter: (i) => s.rsi[i] != null && s.rsi[i] < 30, exit: (i) => s.rsi[i] != null && s.rsi[i] > 70 },
    breakout: { enter: (i) => i >= 21 && c[i] > hh(i, 20), exit: (i) => i >= 11 && c[i] < ll(i, 10) },
    trend_rsi: { enter: (i) => s.sma200[i] != null && c[i] > s.sma200[i] && s.rsi[i] < 40, exit: (i) => s.rsi[i] > 65 || (s.sma200[i] != null && c[i] < s.sma200[i]) },
    pro_scalper: {
      enter: (i) => {
        const anchor = s.vwap?.[i] ?? ema50[i];
        return anchor != null && c[i] > anchor && s.ema9[i] > s.ema21[i] && s.rsi[i] > 50 && s.rsi[i] < 75 && s.hist[i] > 0 && rvolA[i] >= 1.5 && c[i] > bars[i - 1].h;
      },
      exit: (i) => dn(s.ema9, s.ema21, i),
      bracket: (i) => {
        const a = s.atr[i] || c[i] * 0.01;
        let lo = Infinity; for (let j = i - 5; j <= i; j++) lo = Math.min(lo, bars[j].l);
        const stop = Math.min(c[i] - 0.5 * a, Math.max(c[i] - 2 * a, lo - 0.1 * a));
        return { stop, target: c[i] + 2 * (c[i] - stop) };
      },
    },
  }[key];
  if (!rules) throw new Error('Unknown strategy');

  const start = 1, splitI = start + Math.floor((n - start) * split);
  let inPos = false, entryI = -1, entryPx = 0, br = null, eq = 100, barsIn = 0;
  const trades = [], equity = [], bh = [], barRets = [];
  const close = (i, px, reason) => {
    const ret = ((px * (1 - cost)) / (entryPx * (1 + cost)) - 1) * 100;
    trades.push({ entryI, exitI: i, entry: entryPx, exit: px, ret, reason });
    inPos = false; br = null;
  };
  for (let i = start; i < n; i++) {
    const before = eq;
    if (inPos) {
      barsIn++;
      if (br && bars[i].l <= br.stop) { eq *= (br.stop / c[i - 1]) * (1 - cost); close(i, br.stop, 'stop'); }
      else if (br && bars[i].h >= br.target) { eq *= (br.target / c[i - 1]) * (1 - cost); close(i, br.target, 'target'); }
      else {
        eq *= c[i] / c[i - 1];
        if (rules.exit(i)) { eq *= 1 - cost; close(i, c[i], 'signal'); }
      }
    } else if (rules.enter(i)) {
      inPos = true; entryI = i; entryPx = c[i]; eq *= 1 - cost;
      br = rules.bracket ? rules.bracket(i) : null;
    }
    barRets.push(eq / before - 1);
    equity.push({ t: bars[i].t, v: eq });
    bh.push({ t: bars[i].t, v: (c[i] / c[start - 1]) * 100 });
  }
  if (inPos) trades.push({ entryI, exitI: n - 1, entry: entryPx, exit: c[n - 1], ret: ((c[n - 1] - entryPx) / entryPx) * 100, open: true });

  let bhPeak = 0, bhDD = 0;
  for (const x of bh) { bhPeak = Math.max(bhPeak, x.v); bhDD = Math.max(bhDD, ((bhPeak - x.v) / bhPeak) * 100); }
  const all = tradeMetrics(trades, barRets, ppy);
  const inS = tradeMetrics(trades.filter((t) => t.entryI < splitI), barRets.slice(0, splitI - start), ppy);
  const outS = tradeMetrics(trades.filter((t) => t.entryI >= splitI), barRets.slice(splitI - start), ppy);
  const bhRets = bh.map((x, i) => (i ? x.v / bh[i - 1].v - 1 : 0));
  return {
    trades, equity, bh, ...all,
    avgTrade: all.expectancy,
    bhRet: (c[n - 1] / c[start - 1] - 1) * 100, bhDD,
    bh_sharpe: annualize(bhRets, ppy).sharpe,
    exposure: (barsIn / Math.max(1, n - start)) * 100,
    inSample: inS, outOfSample: outS, splitT: bars[splitI]?.t, costBps,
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
