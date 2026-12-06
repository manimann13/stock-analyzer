// Extra indicators (pure functions, no DOM). Arrays align 1:1 with bars; null = not enough data yet.
import { ema, sma, atr } from './indicators.js';

// SMA that tolerates leading nulls (e.g. smoothing another indicator).
export function smaN(arr, n) {
  const out = new Array(arr.length).fill(null);
  let s = 0, cnt = 0;
  for (let i = 0; i < arr.length; i++) {
    const x = arr[i];
    if (x == null) { s = 0; cnt = 0; continue; }
    s += x; cnt++;
    if (cnt > n) s -= arr[i - n];
    if (cnt >= n) out[i] = s / n;
  }
  return out;
}

const hh = (bars, i, n) => { let m = -Infinity; for (let j = Math.max(0, i - n + 1); j <= i; j++) m = Math.max(m, bars[j].h); return m; };
const ll = (bars, i, n) => { let m = Infinity; for (let j = Math.max(0, i - n + 1); j <= i; j++) m = Math.min(m, bars[j].l); return m; };

export function stochastic(bars, k = 14, d = 3, smooth = 3) {
  const raw = bars.map((b, i) => { if (i < k - 1) return null; const H = hh(bars, i, k), L = ll(bars, i, k); return H > L ? ((b.c - L) / (H - L)) * 100 : 50; });
  const K = smaN(raw, smooth);
  return { k: K, d: smaN(K, d) };
}

export function stochRsi(rsiArr, n = 14, k = 3, d = 3) {
  const raw = rsiArr.map((r, i) => {
    if (r == null || i < n - 1) return null;
    let H = -Infinity, L = Infinity;
    for (let j = i - n + 1; j <= i; j++) { if (rsiArr[j] == null) return null; H = Math.max(H, rsiArr[j]); L = Math.min(L, rsiArr[j]); }
    return H > L ? ((r - L) / (H - L)) * 100 : 50;
  });
  const K = smaN(raw, k);
  return { k: K, d: smaN(K, d) };
}

// Wilder ADX with +DI / -DI.
export function adx(bars, n = 14) {
  const len = bars.length, out = { adx: new Array(len).fill(null), pdi: new Array(len).fill(null), mdi: new Array(len).fill(null) };
  if (len < n * 2 + 1) return out;
  let tr = 0, pdm = 0, mdm = 0;
  const dx = new Array(len).fill(null);
  for (let i = 1; i < len; i++) {
    const b = bars[i], p = bars[i - 1];
    const up = b.h - p.h, dn = p.l - b.l;
    const t = Math.max(b.h - b.l, Math.abs(b.h - p.c), Math.abs(b.l - p.c));
    const pd = up > dn && up > 0 ? up : 0, md = dn > up && dn > 0 ? dn : 0;
    if (i <= n) { tr += t; pdm += pd; mdm += md; if (i < n) continue; }
    else { tr = tr - tr / n + t; pdm = pdm - pdm / n + pd; mdm = mdm - mdm / n + md; }
    const P = tr ? (pdm / tr) * 100 : 0, M = tr ? (mdm / tr) * 100 : 0;
    out.pdi[i] = P; out.mdi[i] = M;
    dx[i] = P + M ? (Math.abs(P - M) / (P + M)) * 100 : 0;
  }
  let a = null, cnt = 0, s = 0;
  for (let i = n; i < len; i++) {
    if (dx[i] == null) continue;
    if (a == null) { s += dx[i]; cnt++; if (cnt === n) { a = s / n; out.adx[i] = a; } continue; }
    a = (a * (n - 1) + dx[i]) / n; out.adx[i] = a;
  }
  return out;
}

export const roc = (c, n = 12) => c.map((x, i) => (i >= n && c[i - n] ? ((x - c[i - n]) / c[i - n]) * 100 : null));

export function keltner(bars, n = 20, mult = 2, atrN = 10) {
  const mid = ema(bars.map((b) => b.c), n), a = atr(bars, atrN);
  return { mid, upper: mid.map((m, i) => (m != null && a[i] != null ? m + mult * a[i] : null)), lower: mid.map((m, i) => (m != null && a[i] != null ? m - mult * a[i] : null)) };
}

export function obv(bars) {
  let s = 0;
  return bars.map((b, i) => { if (i) s += b.c > bars[i - 1].c ? b.v : b.c < bars[i - 1].c ? -b.v : 0; return s; });
}

export function mfi(bars, n = 14) {
  const tp = bars.map((b) => (b.h + b.l + b.c) / 3);
  return bars.map((_, i) => {
    if (i < n) return null;
    let pos = 0, neg = 0;
    for (let j = i - n + 1; j <= i; j++) { const f = tp[j] * bars[j].v; if (tp[j] > tp[j - 1]) pos += f; else if (tp[j] < tp[j - 1]) neg += f; }
    return neg === 0 ? 100 : 100 - 100 / (1 + pos / neg);
  });
}

export function adLine(bars) {
  let s = 0;
  return bars.map((b) => { const r = b.h - b.l; s += r ? (((b.c - b.l) - (b.h - b.c)) / r) * b.v : 0; return s; });
}

// Relative volume vs the prior n bars (excludes the current bar from its own average).
export function rvol(bars, n = 20) {
  const v = bars.map((b) => b.v);
  return v.map((x, i) => { if (i < n) return null; let s = 0; for (let j = i - n; j < i; j++) s += v[j]; return s ? x / (s / n) : null; });
}

export function anchoredVwap(bars, from) {
  const out = new Array(bars.length).fill(null);
  if (from == null || from < 0) return out;
  let pv = 0, vol = 0;
  for (let i = from; i < bars.length; i++) { const b = bars[i], tp = (b.h + b.l + b.c) / 3; pv += tp * b.v; vol += b.v; out[i] = vol ? pv / vol : tp; }
  return out;
}

// Historical volatility (annualized stdev of log returns).
export function histVol(c, n = 20, perYear = 252) {
  if (c.length < n + 1) return null;
  const r = [];
  for (let i = c.length - n; i < c.length; i++) r.push(Math.log(c[i] / c[i - 1]));
  const m = r.reduce((a, x) => a + x, 0) / n;
  return Math.sqrt(r.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1)) * Math.sqrt(perYear);
}

// Volume profile from OHLCV: spreads each bar's volume evenly over its high-low range (an approximation of tick data).
export function volumeProfile(bars, rows = 32) {
  if (!bars.length) return null;
  let lo = Infinity, hi = -Infinity;
  for (const b of bars) { lo = Math.min(lo, b.l); hi = Math.max(hi, b.h); }
  if (!(hi > lo)) return null;
  const step = (hi - lo) / rows, vol = new Array(rows).fill(0);
  for (const b of bars) {
    const a = Math.max(0, Math.floor((b.l - lo) / step)), z = Math.min(rows - 1, Math.floor((b.h - lo) / step));
    const share = b.v / (z - a + 1);
    for (let k = a; k <= z; k++) vol[k] += share;
  }
  const total = vol.reduce((s, x) => s + x, 0);
  let poc = 0;
  vol.forEach((x, k) => { if (x > vol[poc]) poc = k; });
  let a = poc, z = poc, acc = vol[poc];
  while (acc < total * 0.7 && (a > 0 || z < rows - 1)) {
    const down = a > 0 ? vol[a - 1] : -1, up = z < rows - 1 ? vol[z + 1] : -1;
    if (up >= down) acc += vol[++z]; else acc += vol[--a];
  }
  const mid = (k) => lo + step * (k + 0.5);
  return { rows: vol.map((v, k) => ({ lo: lo + step * k, hi: lo + step * (k + 1), v })), poc: mid(poc), vah: lo + step * (z + 1), val: lo + step * a, total };
}

export const PERIODS_PER_YEAR = { '1m': 98280, '3m': 32760, '5m': 19656, '15m': 6552, '30m': 3276, '1h': 1764, '4h': 504, '1d': 252, '1w': 52, '1mo': 12 };

export function computeExtra(bars, rsiArr) {
  const c = bars.map((b) => b.c);
  const st = stochastic(bars), sr = stochRsi(rsiArr || []), ad = adx(bars), kc = keltner(bars);
  return {
    ema20: ema(c, 20), ema50: ema(c, 50), ema100: ema(c, 100), ema200: ema(c, 200), sma20: sma(c, 20), sma100: sma(c, 100),
    stochK: st.k, stochD: st.d, srsiK: sr.k, srsiD: sr.d, adx: ad.adx, pdi: ad.pdi, mdi: ad.mdi, roc: roc(c),
    kcU: kc.upper, kcM: kc.mid, kcL: kc.lower, obv: obv(bars), mfi: mfi(bars), ad: adLine(bars), rvol: rvol(bars),
  };
}
