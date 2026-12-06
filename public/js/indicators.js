// Technical indicators + rules-based pattern engine.
// Pure functions, no DOM — runs in the browser and in Node (for tests).
// Every event is placed on the bar where it was *confirmed*, using only data up to that bar,
// so the backtester never peeks into the future.
// This is a transparent scoring system, NOT a predictive model or financial advice.

// ---------------------------------------------------------------- indicators
export function sma(v, n) {
  const out = new Array(v.length).fill(null);
  let s = 0;
  for (let i = 0; i < v.length; i++) {
    s += v[i];
    if (i >= n) s -= v[i - n];
    if (i >= n - 1) out[i] = s / n;
  }
  return out;
}

export function ema(v, n) {
  const out = new Array(v.length).fill(null);
  if (v.length < n) return out;
  const k = 2 / (n + 1);
  let s = 0;
  for (let i = 0; i < n; i++) s += v[i];
  let prev = s / n;
  out[n - 1] = prev;
  for (let i = n; i < v.length; i++) { prev = v[i] * k + prev * (1 - k); out[i] = prev; }
  return out;
}

export function rsi(c, n = 14) {
  const out = new Array(c.length).fill(null);
  if (c.length <= n) return out;
  let g = 0, l = 0;
  for (let i = 1; i <= n; i++) { const d = c[i] - c[i - 1]; if (d > 0) g += d; else l -= d; }
  g /= n; l /= n;
  const val = () => (l === 0 ? 100 : 100 - 100 / (1 + g / l));
  out[n] = val();
  for (let i = n + 1; i < c.length; i++) {
    const d = c[i] - c[i - 1];
    g = (g * (n - 1) + (d > 0 ? d : 0)) / n;
    l = (l * (n - 1) + (d < 0 ? -d : 0)) / n;
    out[i] = val();
  }
  return out;
}

export function macd(c, f = 12, s = 26, sig = 9) {
  const ef = ema(c, f), es = ema(c, s);
  const line = c.map((_, i) => (ef[i] != null && es[i] != null ? ef[i] - es[i] : null));
  const signal = new Array(c.length).fill(null);
  const start = line.findIndex((x) => x != null);
  if (start >= 0) ema(line.slice(start), sig).forEach((x, j) => { signal[start + j] = x; });
  const hist = line.map((x, i) => (x != null && signal[i] != null ? x - signal[i] : null));
  return { line, signal, hist };
}

export function bollinger(c, n = 20, k = 2) {
  const mid = sma(c, n);
  const upper = new Array(c.length).fill(null), lower = new Array(c.length).fill(null), width = new Array(c.length).fill(null);
  for (let i = n - 1; i < c.length; i++) {
    let s = 0;
    for (let j = i - n + 1; j <= i; j++) s += (c[j] - mid[i]) ** 2;
    const sd = Math.sqrt(s / n);
    upper[i] = mid[i] + k * sd; lower[i] = mid[i] - k * sd;
    width[i] = mid[i] ? (upper[i] - lower[i]) / mid[i] : null;
  }
  return { upper, mid, lower, width };
}

export function atr(bars, n = 14) {
  const out = new Array(bars.length).fill(null);
  if (bars.length < n) return out;
  const tr = bars.map((b, i) => (i === 0 ? b.h - b.l : Math.max(b.h - b.l, Math.abs(b.h - bars[i - 1].c), Math.abs(b.l - bars[i - 1].c))));
  let a = 0;
  for (let i = 0; i < n; i++) a += tr[i];
  a /= n; out[n - 1] = a;
  for (let i = n; i < bars.length; i++) { a = (a * (n - 1) + tr[i]) / n; out[i] = a; }
  return out;
}

// Session VWAP, resetting each exchange-local calendar day.
export function vwap(bars, gmtoffset = 0) {
  const out = new Array(bars.length).fill(null);
  let day = null, pv = 0, vol = 0;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const d = Math.floor((b.t + gmtoffset) / 86400);
    if (d !== day) { day = d; pv = 0; vol = 0; }
    const tp = (b.h + b.l + b.c) / 3;
    pv += tp * b.v; vol += b.v;
    out[i] = vol > 0 ? pv / vol : tp;
  }
  return out;
}

export function computeSeries(bars, { intraday = true, gmtoffset = 0 } = {}) {
  const c = bars.map((b) => b.c), v = bars.map((b) => b.v);
  const s = { ema9: ema(c, 9), ema21: ema(c, 21), sma50: sma(c, 50), sma200: sma(c, 200), rsi: rsi(c, 14), atr: atr(bars, 14), volAvg: sma(v, 20) };
  const m = macd(c); s.macd = m.line; s.signal = m.signal; s.hist = m.hist;
  const bb = bollinger(c); s.bbU = bb.upper; s.bbM = bb.mid; s.bbL = bb.lower; s.bbW = bb.width;
  if (intraday) s.vwap = vwap(bars, gmtoffset);
  return s;
}

// ---------------------------------------------------------------- pivots
// A pivot at i needs k bars on each side, so it is only *known* at bar i+k.
export function pivots(bars, k = 3, start = 0) {
  const highs = [], lows = [];
  for (let i = Math.max(k, start); i < bars.length - k; i++) {
    let hi = true, lo = true;
    for (let j = i - k; j <= i + k; j++) {
      if (j === i) continue;
      if (bars[j].h >= bars[i].h) hi = false;
      if (bars[j].l <= bars[i].l) lo = false;
      if (!hi && !lo) break;
    }
    if (hi) highs.push({ i, p: bars[i].h });
    if (lo) lows.push({ i, p: bars[i].l });
  }
  return { highs, lows };
}

// ---------------------------------------------------------------- candlesticks
function candlePatterns(bars, i, scale) {
  const res = [];
  if (i < 2 || !scale) return res;
  const b = bars[i], p = bars[i - 1], pp = bars[i - 2];
  const body = Math.abs(b.c - b.o), range = b.h - b.l;
  if (range <= 0) return res;
  const upper = b.h - Math.max(b.o, b.c), lower = Math.min(b.o, b.c) - b.l;
  const bull = b.c > b.o, bear = b.c < b.o;
  const pBody = Math.abs(p.c - p.o), ppBody = Math.abs(pp.c - pp.o);
  const trend = i >= 6 ? Math.sign(bars[i - 1].c - bars[i - 6].c) : 0;
  const meaningful = range >= 0.5 * scale;

  if (meaningful && body <= 0.1 * range) res.push({ name: 'Doji', dir: 'neutral' });
  if (meaningful && trend < 0 && lower >= 2 * body && upper <= 0.25 * range && body >= 0.05 * range) res.push({ name: 'Hammer', dir: 'bull' });
  if (meaningful && trend > 0 && upper >= 2 * body && lower <= 0.25 * range && body >= 0.05 * range) res.push({ name: 'Shooting star', dir: 'bear' });
  if (body >= 0.3 * scale && pBody > 0) {
    if (p.c < p.o && bull && b.o <= p.c && b.c >= p.o && body > pBody) res.push({ name: 'Bullish engulfing', dir: 'bull' });
    if (p.c > p.o && bear && b.o >= p.c && b.c <= p.o && body > pBody) res.push({ name: 'Bearish engulfing', dir: 'bear' });
  }
  if (ppBody >= 0.6 * scale && pBody <= 0.35 * ppBody) {
    const ppMid = (pp.o + pp.c) / 2;
    if (pp.c < pp.o && bull && b.c > ppMid && body >= 0.5 * ppBody) res.push({ name: 'Morning star', dir: 'bull' });
    if (pp.c > pp.o && bear && b.c < ppMid && body >= 0.5 * ppBody) res.push({ name: 'Evening star', dir: 'bear' });
  }
  const strong = (x) => Math.abs(x.c - x.o) >= 0.5 * (x.h - x.l) && Math.abs(x.c - x.o) >= 0.3 * scale;
  if ([pp, p, b].every((x) => x.c > x.o && strong(x)) && p.c > pp.c && b.c > p.c) res.push({ name: 'Three white soldiers', dir: 'bull' });
  if ([pp, p, b].every((x) => x.c < x.o && strong(x)) && p.c < pp.c && b.c < p.c) res.push({ name: 'Three black crows', dir: 'bear' });
  // Additional single/two-bar patterns
  if (meaningful && trend < 0 && upper >= 2 * body && lower <= 0.25 * range && body >= 0.05 * range) res.push({ name: 'Inverted hammer', dir: 'bull' });
  if (meaningful && trend > 0 && lower >= 2 * body && upper <= 0.25 * range && body >= 0.05 * range) res.push({ name: 'Hanging man', dir: 'bear' });
  if (b.h < p.h && b.l > p.l && (p.h - p.l) >= 0.5 * scale) res.push({ name: 'Inside bar', dir: 'neutral' });
  if (b.h > p.h && b.l < p.l && body >= 0.5 * range && range >= scale) res.push({ name: 'Outside bar', dir: bull ? 'bull' : 'bear' });
  if (meaningful && range >= scale && lower >= range * 0.66 && body <= range * 0.25) res.push({ name: 'Bullish pin bar', dir: 'bull' });
  if (meaningful && range >= scale && upper >= range * 0.66 && body <= range * 0.25) res.push({ name: 'Bearish pin bar', dir: 'bear' });
  if (body >= 0.95 * range && body >= 0.8 * scale) res.push({ name: bull ? 'Bullish marubozu' : 'Bearish marubozu', dir: bull ? 'bull' : 'bear' });
  return res;
}

const crossUp = (a, b, i) => a[i] != null && b[i] != null && a[i - 1] != null && b[i - 1] != null && a[i - 1] <= b[i - 1] && a[i] > b[i];
const crossDown = (a, b, i) => a[i] != null && b[i] != null && a[i - 1] != null && b[i - 1] != null && a[i - 1] >= b[i - 1] && a[i] < b[i];

// ---------------------------------------------------------------- event detection
export const PATTERN_INFO = {
  'Doji': 'Open ≈ close — indecision.',
  'Hammer': 'Long lower wick after a decline — buyers stepped in.',
  'Shooting star': 'Long upper wick after a rise — sellers stepped in.',
  'Bullish engulfing': 'Up candle fully engulfs the prior down candle.',
  'Bearish engulfing': 'Down candle fully engulfs the prior up candle.',
  'Morning star': 'Three-bar bottom reversal.',
  'Evening star': 'Three-bar top reversal.',
  'Three white soldiers': 'Three strong up candles in a row.',
  'Three black crows': 'Three strong down candles in a row.',
  'Inverted hammer': 'Long upper wick after a decline — buyers tested higher.',
  'Hanging man': 'Hammer shape after a rise — possible exhaustion.',
  'Inside bar': 'Range inside the prior bar — compression.',
  'Outside bar': 'Range engulfs the prior bar’s high and low.',
  'Bullish pin bar': 'Long lower tail rejecting lower prices.',
  'Bearish pin bar': 'Long upper tail rejecting higher prices.',
  'Bullish marubozu': 'Full-body up candle with almost no wicks.',
  'Bearish marubozu': 'Full-body down candle with almost no wicks.',
  'EMA 9/21 bull cross': 'Fast EMA crossed above slow EMA.',
  'EMA 9/21 bear cross': 'Fast EMA crossed below slow EMA.',
  'Golden cross (50/200)': 'SMA 50 crossed above SMA 200.',
  'Death cross (50/200)': 'SMA 50 crossed below SMA 200.',
  'MACD bull cross': 'MACD crossed above its signal line.',
  'MACD bear cross': 'MACD crossed below its signal line.',
  '20-bar breakout': 'Closed above the highest high of the prior 20 bars.',
  '20-bar breakdown': 'Closed below the lowest low of the prior 20 bars.',
  'Gap up': 'Opened above the prior bar’s high.',
  'Gap down': 'Opened below the prior bar’s low.',
  'Bullish RSI divergence': 'Price made a lower low but RSI made a higher low.',
  'Bearish RSI divergence': 'Price made a higher high but RSI made a lower high.',
  'Bullish MACD divergence': 'Price made a lower low but MACD made a higher low.',
  'Bearish MACD divergence': 'Price made a higher high but MACD made a lower high.',
  'Double top': 'Two similar highs, then a close below the trough between them.',
  'Double bottom': 'Two similar lows, then a close above the peak between them.',
  'Head & shoulders': 'Higher middle peak between two shoulders; neckline broken.',
  'Inverse head & shoulders': 'Lower middle trough between two shoulders; neckline broken.',
};
export const PATTERN_NAMES = Object.keys(PATTERN_INFO);

const KIND_WEIGHT = { candle: 8, cross: 8, breakout: 15, gap: 6, divergence: 10, structure: 15 };

export function detectEvents(bars, s, { start = 21 } = {}) {
  const n = bars.length, c = bars.map((b) => b.c), ev = [];
  if (n < 30) return ev;
  const atrF = s.atr.find((x) => x != null) || (bars[0].h - bars[0].l);
  const scaleAt = (i) => s.atr[i] || atrF;
  const push = (i, name, dir, kind, extra) => ev.push({ i, t: bars[i].t, name, dir, kind, ...extra });

  for (let i = Math.max(start, 2); i < n; i++) {
    const sc = scaleAt(i);
    for (const p of candlePatterns(bars, i, sc)) push(i, p.name, p.dir, 'candle');
    if (crossUp(s.ema9, s.ema21, i)) push(i, 'EMA 9/21 bull cross', 'bull', 'cross');
    if (crossDown(s.ema9, s.ema21, i)) push(i, 'EMA 9/21 bear cross', 'bear', 'cross');
    if (crossUp(s.sma50, s.sma200, i)) push(i, 'Golden cross (50/200)', 'bull', 'cross');
    if (crossDown(s.sma50, s.sma200, i)) push(i, 'Death cross (50/200)', 'bear', 'cross');
    if (crossUp(s.macd, s.signal, i)) push(i, 'MACD bull cross', 'bull', 'cross');
    if (crossDown(s.macd, s.signal, i)) push(i, 'MACD bear cross', 'bear', 'cross');
    if (i >= 21) {
      let hi = -Infinity, lo = Infinity;
      for (let j = i - 20; j < i; j++) { if (bars[j].h > hi) hi = bars[j].h; if (bars[j].l < lo) lo = bars[j].l; }
      if (c[i] > hi && c[i - 1] <= hi) push(i, '20-bar breakout', 'bull', 'breakout');
      if (c[i] < lo && c[i - 1] >= lo) push(i, '20-bar breakdown', 'bear', 'breakout');
    }
    const p = bars[i - 1], b = bars[i];
    if (b.o > p.h + 0.25 * sc) push(i, 'Gap up', 'bull', 'gap', { gap: [p.h, b.o] });
    if (b.o < p.l - 0.25 * sc) push(i, 'Gap down', 'bear', 'gap', { gap: [b.o, p.l] });
  }

  // Structural patterns from pivots (k=3) — each confirmed no earlier than pivot+k.
  const K = 3;
  const { highs, lows } = pivots(bars, K, Math.max(0, start - 80));
  const tolAt = (i) => Math.max(0.6 * scaleAt(i), c[i] * 0.006);

  const divergence = (pv, osc, bull, label) => {
    for (let a = 0; a < pv.length - 1; a++) {
      const x = pv[a], y = pv[a + 1];
      const conf = y.i + K;
      if (conf >= n || conf < start || y.i - x.i < 5 || y.i - x.i > 60) continue;
      if (osc[x.i] == null || osc[y.i] == null) continue;
      const priceOk = bull ? y.p < x.p : y.p > x.p;
      const oscOk = bull ? osc[y.i] > osc[x.i] : osc[y.i] < osc[x.i];
      const zoneOk = label === 'RSI' ? (bull ? osc[x.i] < 45 : osc[x.i] > 55) : true;
      if (priceOk && oscOk && zoneOk) push(conf, `${bull ? 'Bullish' : 'Bearish'} ${label} divergence`, bull ? 'bull' : 'bear', 'divergence', { ref: [x.i, y.i] });
    }
  };
  divergence(lows, s.rsi, true, 'RSI'); divergence(highs, s.rsi, false, 'RSI');
  divergence(lows, s.macd, true, 'MACD'); divergence(highs, s.macd, false, 'MACD');

  const firstClose = (from, to, test) => { for (let j = from; j < Math.min(n, to); j++) if (test(c[j], j)) return j; return -1; };
  const minLow = (a, b) => { let m = Infinity; for (let j = a; j <= b; j++) m = Math.min(m, bars[j].l); return m; };
  const maxHigh = (a, b) => { let m = -Infinity; for (let j = a; j <= b; j++) m = Math.max(m, bars[j].h); return m; };

  for (let a = 0; a < highs.length - 1; a++) { // double top
    const x = highs[a], y = highs[a + 1], tol = tolAt(y.i);
    if (y.i - x.i < 5 || y.i - x.i > 80 || Math.abs(x.p - y.p) > tol) continue;
    const trough = minLow(x.i, y.i);
    if ((x.p + y.p) / 2 - trough < 1.5 * scaleAt(y.i)) continue;
    const top = Math.max(x.p, y.p) + tol;
    const j = firstClose(y.i + 1, y.i + 30, (cl) => cl > top || cl < trough);
    if (j >= Math.max(start, y.i + K) && c[j] < trough) push(j, 'Double top', 'bear', 'structure', { ref: [x.i, y.i], level: trough });
  }
  for (let a = 0; a < lows.length - 1; a++) { // double bottom
    const x = lows[a], y = lows[a + 1], tol = tolAt(y.i);
    if (y.i - x.i < 5 || y.i - x.i > 80 || Math.abs(x.p - y.p) > tol) continue;
    const peak = maxHigh(x.i, y.i);
    if (peak - (x.p + y.p) / 2 < 1.5 * scaleAt(y.i)) continue;
    const bottom = Math.min(x.p, y.p) - tol;
    const j = firstClose(y.i + 1, y.i + 30, (cl) => cl < bottom || cl > peak);
    if (j >= Math.max(start, y.i + K) && c[j] > peak) push(j, 'Double bottom', 'bull', 'structure', { ref: [x.i, y.i], level: peak });
  }
  for (let a = 0; a < highs.length - 2; a++) { // head & shoulders
    const L = highs[a], H = highs[a + 1], R = highs[a + 2], tol = tolAt(R.i) * 1.5;
    if (R.i - L.i > 120 || H.p < Math.max(L.p, R.p) + 0.5 * scaleAt(H.i) || Math.abs(L.p - R.p) > tol) continue;
    const neck = (minLow(L.i, H.i) + minLow(H.i, R.i)) / 2;
    const j = firstClose(R.i + 1, R.i + 30, (cl) => cl > H.p || cl < neck);
    if (j >= Math.max(start, R.i + K) && c[j] < neck) push(j, 'Head & shoulders', 'bear', 'structure', { ref: [L.i, H.i, R.i], level: neck });
  }
  for (let a = 0; a < lows.length - 2; a++) { // inverse head & shoulders
    const L = lows[a], H = lows[a + 1], R = lows[a + 2], tol = tolAt(R.i) * 1.5;
    if (R.i - L.i > 120 || H.p > Math.min(L.p, R.p) - 0.5 * scaleAt(H.i) || Math.abs(L.p - R.p) > tol) continue;
    const neck = (maxHigh(L.i, H.i) + maxHigh(H.i, R.i)) / 2;
    const j = firstClose(R.i + 1, R.i + 30, (cl) => cl < H.p || cl > neck);
    if (j >= Math.max(start, R.i + K) && c[j] > neck) push(j, 'Inverse head & shoulders', 'bull', 'structure', { ref: [L.i, H.i, R.i], level: neck });
  }

  ev.sort((a, b) => a.i - b.i);
  return ev;
}

// ---------------------------------------------------------------- current formations
function regress(pts) {
  const n = pts.length, mx = pts.reduce((a, p) => a + p.i, 0) / n, my = pts.reduce((a, p) => a + p.p, 0) / n;
  let num = 0, den = 0;
  for (const p of pts) { num += (p.i - mx) * (p.p - my); den += (p.i - mx) ** 2; }
  const slope = den ? num / den : 0;
  return { slope, at: (i) => my + slope * (i - mx) };
}

export function formations(bars, atrL, window = 60) {
  const n = bars.length;
  if (n < window) return [];
  const { highs, lows } = pivots(bars, 2, n - window);
  const H = highs.slice(-4), L = lows.slice(-4);
  if (H.length < 2 || L.length < 2) return [];
  const up = regress(H), lo = regress(L);
  const first = Math.min(H[0].i, L[0].i), last = n - 1, span = last - first;
  const rise = (r) => r.slope * span;
  const flat = (r) => Math.abs(rise(r)) < 0.75 * atrL;
  const upS = rise(up), loS = rise(lo);
  const widthStart = up.at(first) - lo.at(first), widthEnd = up.at(last) - lo.at(last);
  if (widthEnd <= 0) return [];
  const converging = widthEnd < widthStart * 0.8;
  const price = bars[last].c;
  let name = null, dir = 'neutral';
  if (flat(up) && loS > 0.75 * atrL) { name = 'Ascending triangle'; dir = 'bull'; }
  else if (flat(lo) && upS < -0.75 * atrL) { name = 'Descending triangle'; dir = 'bear'; }
  else if (upS < -0.75 * atrL && loS > 0.75 * atrL) { name = 'Symmetrical triangle'; dir = 'neutral'; }
  else if (upS > 0 && loS > 0 && converging && loS > upS) { name = 'Rising wedge'; dir = 'bear'; }
  else if (upS < 0 && loS < 0 && converging && upS < loS) { name = 'Falling wedge'; dir = 'bull'; }
  else if (!converging && upS > 0.75 * atrL && loS > 0.75 * atrL) { name = 'Rising channel'; dir = 'bull'; }
  else if (!converging && upS < -0.75 * atrL && loS < -0.75 * atrL) { name = 'Falling channel'; dir = 'bear'; }
  if (!name) return [];
  let state = 'forming';
  if (price > up.at(last) + 0.25 * atrL) state = 'broke out above';
  else if (price < lo.at(last) - 0.25 * atrL) state = 'broke down below';
  return [{
    name, dir, state,
    lines: [
      { i1: first, p1: up.at(first), i2: last, p2: up.at(last), role: 'upper' },
      { i1: first, p1: lo.at(first), i2: last, p2: lo.at(last), role: 'lower' },
    ],
  }];
}

// ---------------------------------------------------------------- levels
function keyLevels(bars, scale, price) {
  const { highs, lows } = pivots(bars, 3, Math.max(0, bars.length - 300));
  const piv = [...highs, ...lows].map((p) => p.p).sort((a, b) => a - b);
  const tol = Math.max(scale * 0.6, price * 0.002);
  const clusters = [];
  for (const x of piv) {
    const cl = clusters[clusters.length - 1];
    if (cl && x - cl.max <= tol) { cl.sum += x; cl.n++; cl.max = x; } else clusters.push({ sum: x, n: 1, max: x });
  }
  const lv = clusters.filter((cl) => cl.n >= 2).map((cl) => ({ price: cl.sum / cl.n, touches: cl.n }));
  return {
    support: lv.filter((l) => l.price < price).sort((a, b) => b.price - a.price).slice(0, 3),
    resistance: lv.filter((l) => l.price > price).sort((a, b) => a.price - b.price).slice(0, 3),
  };
}

export function fibonacci(bars, look = 120) {
  const n = bars.length, start = Math.max(0, n - look);
  let hi = -Infinity, lo = Infinity, hiI = start, loI = start;
  for (let i = start; i < n; i++) {
    if (bars[i].h > hi) { hi = bars[i].h; hiI = i; }
    if (bars[i].l < lo) { lo = bars[i].l; loI = i; }
  }
  if (!(hi > lo)) return null;
  const up = hiI > loI; // swing went low → high, so retracements are measured down from the high
  const ratios = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
  return { high: hi, low: lo, up, levels: ratios.map((r) => ({ r, price: up ? hi - (hi - lo) * r : lo + (hi - lo) * r })) };
}

// ---------------------------------------------------------------- main analysis
export function analyze(bars, { intraday = true, gmtoffset = 0 } = {}) {
  const n = bars.length;
  const empty = { score: 0, label: 'Not enough data', signals: [], events: [], formations: [], fib: null, series: {}, levels: { support: [], resistance: [] }, stats: {} };
  if (n < 30) return empty;

  const s = computeSeries(bars, { intraday, gmtoffset });
  const c = bars.map((b) => b.c), v = bars.map((b) => b.v);
  const L = n - 1, price = c[L];
  const atrL = s.atr[L] || (bars[L].h - bars[L].l) || price * 0.01;
  const events = detectEvents(bars, s);
  const forms = formations(bars, atrL);
  const fib = fibonacci(bars);

  const signals = [];
  const add = (text, dir, w) => signals.push({ text, dir, w });
  const f2 = (x) => x.toFixed(2);

  if (s.sma50[L] != null) price > s.sma50[L] ? add(`Price above SMA 50 (${f2(s.sma50[L])})`, 'bull', 10) : add(`Price below SMA 50 (${f2(s.sma50[L])})`, 'bear', -10);
  if (s.sma50[L] != null && s.sma200[L] != null) s.sma50[L] > s.sma200[L] ? add('SMA 50 above SMA 200 (uptrend)', 'bull', 10) : add('SMA 50 below SMA 200 (downtrend)', 'bear', -10);
  if (s.ema9[L] != null && s.ema21[L] != null) s.ema9[L] > s.ema21[L] ? add('EMA 9 above EMA 21 (short-term up)', 'bull', 10) : add('EMA 9 below EMA 21 (short-term down)', 'bear', -10);
  if (s.hist[L] != null) {
    s.hist[L] > 0 ? add('MACD histogram positive', 'bull', 8) : add('MACD histogram negative', 'bear', -8);
    if (s.hist[L - 1] != null) {
      if (s.hist[L] > s.hist[L - 1] && s.hist[L] < 0) add('MACD momentum improving', 'bull', 4);
      if (s.hist[L] < s.hist[L - 1] && s.hist[L] > 0) add('MACD momentum fading', 'bear', -4);
    }
  }
  const r = s.rsi[L];
  if (r != null) {
    if (r >= 70) add(`RSI ${r.toFixed(0)} — overbought`, 'bear', -10);
    else if (r <= 30) add(`RSI ${r.toFixed(0)} — oversold (bounce watch)`, 'bull', 10);
    else if (r >= 50) add(`RSI ${r.toFixed(0)} — bullish zone`, 'bull', 5);
    else add(`RSI ${r.toFixed(0)} — bearish zone`, 'bear', -5);
  }
  if (s.vwap && s.vwap[L] != null) price > s.vwap[L] ? add(`Above VWAP (${f2(s.vwap[L])})`, 'bull', 6) : add(`Below VWAP (${f2(s.vwap[L])})`, 'bear', -6);
  let squeeze = false;
  if (s.bbU[L] != null) {
    if (price > s.bbU[L]) add('Closed above upper Bollinger band (extended)', 'neutral', 0);
    if (price < s.bbL[L]) add('Closed below lower Bollinger band (extended)', 'neutral', 0);
    const widths = s.bbW.slice(Math.max(0, n - 120)).filter((x) => x != null).sort((a, b) => a - b);
    if (widths.length > 40 && s.bbW[L] <= widths[Math.floor(widths.length * 0.1)]) { squeeze = true; add('Bollinger squeeze — volatility compressed, watch for a break', 'neutral', 0); }
  }
  const VL = v[L] > 0 ? L : L - 1; // Yahoo often appends a zero-volume placeholder bar
  const volRatio = s.volAvg[VL] ? v[VL] / s.volAvg[VL] : null;
  const volPrev = s.volAvg[L - 1] ? v[L - 1] / s.volAvg[L - 1] : null;
  const spike = Math.max(volRatio || 0, volPrev || 0);
  if (spike >= 2) add(`Volume spike (${spike.toFixed(1)}× 20-bar avg)`, 'neutral', 0);

  for (const fm of forms) {
    const w = fm.dir === 'bull' ? 6 : fm.dir === 'bear' ? -6 : 0;
    const bump = fm.state === 'broke out above' ? 8 : fm.state === 'broke down below' ? -8 : 0;
    add(`${fm.name} — ${fm.state}`, bump > 0 ? 'bull' : bump < 0 ? 'bear' : fm.dir, w + bump);
  }

  const recent = events.filter((e) => e.i >= L - 2 || ((e.kind === 'structure' || e.kind === 'divergence') && e.i >= L - 5));
  const seen = new Set();
  for (const e of [...recent].reverse()) {
    if (seen.has(e.name)) continue;
    seen.add(e.name);
    const ago = L - e.i;
    const when = ago === 0 ? 'this bar' : `${ago} bar${ago > 1 ? 's' : ''} ago`;
    const base = KIND_WEIGHT[e.kind] || 8;
    const w = e.dir === 'bull' ? base : e.dir === 'bear' ? -base : 0;
    add(`${e.name} (${when})`, e.dir, spike >= 2 && w ? Math.round(w * 1.25) : w);
  }

  if (fib) {
    const near = fib.levels.slice(1, -1).find((l) => Math.abs(price - l.price) <= 0.5 * atrL);
    if (near) add(`At ${(near.r * 100).toFixed(1)}% Fibonacci retracement (${f2(near.price)})`, 'neutral', 0);
  }

  const score = Math.max(-100, Math.min(100, Math.round(signals.reduce((a, x) => a + x.w, 0))));
  const label = score >= 40 ? 'Strong bullish' : score >= 15 ? 'Bullish' : score > -15 ? 'Neutral' : score > -40 ? 'Bearish' : 'Strong bearish';

  return {
    score, label, signals, events, formations: forms, fib, series: s,
    levels: keyLevels(bars, atrL, price),
    stats: { price, rsi: r, atr: atrL, atrPct: (atrL / price) * 100, volRatio, change: ((price - c[0]) / c[0]) * 100, squeeze, spike },
  };
}

// ---------------------------------------------------------------- plain-English summary
export function describe(a, { symbol = '', tfLabel = '' } = {}) {
  if (!a || a.label === 'Not enough data') return ['Not enough price history on this timeframe yet to describe the chart.'];
  const s = a.series, L = s.rsi.length - 1, p = a.stats.price, out = [];
  const above = (x) => x != null && p > x;
  const fmt = (x) => x.toFixed(2);

  let trend;
  if (s.sma50[L] != null && s.sma200[L] != null) {
    const longUp = s.sma50[L] > s.sma200[L];
    trend = `${symbol} is in a longer-term ${longUp ? 'uptrend' : 'downtrend'} on the ${tfLabel} chart (SMA 50 ${longUp ? 'above' : 'below'} SMA 200) and is trading ${above(s.sma50[L]) ? 'above' : 'below'} its 50-bar average.`;
  } else if (s.sma50[L] != null) {
    trend = `${symbol} is trading ${above(s.sma50[L]) ? 'above' : 'below'} its 50-bar average on the ${tfLabel} chart.`;
  } else trend = `${symbol} has limited history on the ${tfLabel} chart.`;
  if (s.ema9[L] != null && s.ema21[L] != null) trend += ` Short-term momentum is ${s.ema9[L] > s.ema21[L] ? 'up' : 'down'} (EMA 9 ${s.ema9[L] > s.ema21[L] ? 'above' : 'below'} EMA 21).`;
  out.push(trend);

  const r = a.stats.rsi;
  if (r != null) {
    const zone = r >= 70 ? 'overbought — rallies this stretched often pause' : r <= 30 ? 'oversold — selling this stretched often pauses or bounces' : r >= 50 ? 'in bullish territory' : 'in bearish territory';
    let m = `RSI is ${r.toFixed(0)}, ${zone}.`;
    if (s.hist[L] != null) m += ` MACD is ${s.hist[L] > 0 ? 'positive' : 'negative'}${s.hist[L - 1] != null ? ` and ${Math.abs(s.hist[L]) > Math.abs(s.hist[L - 1]) ? 'strengthening' : 'weakening'}` : ''}.`;
    out.push(m);
  }

  const sup = a.levels.support[0], res = a.levels.resistance[0];
  if (sup || res) {
    const parts = [];
    if (res) parts.push(`resistance near ${fmt(res.price)} (${(((res.price - p) / p) * 100).toFixed(1)}% above)`);
    if (sup) parts.push(`support near ${fmt(sup.price)} (${(((p - sup.price) / p) * 100).toFixed(1)}% below)`);
    out.push(`Nearest ${parts.join(' and ')}.`);
  } else out.push('Price is away from any well-tested support or resistance in the loaded history.');

  for (const fm of a.formations) out.push(`A ${fm.name.toLowerCase()} is visible and price has ${fm.state === 'forming' ? 'not broken out yet' : fm.state + ' it'}.`);

  const L2 = a.events.length ? a.events[a.events.length - 1] : null;
  const fresh = a.events.filter((e) => e.i >= L - 3 && e.dir !== 'neutral');
  if (fresh.length) out.push(`Fresh signals: ${[...new Set(fresh.map((e) => e.name))].join(', ')}.`);
  else if (L2) out.push(`Most recent pattern: ${L2.name} (${L - L2.i} bars ago).`);

  const vol = [];
  vol.push(`Typical bar range is ${a.stats.atrPct.toFixed(2)}% (ATR)`);
  if (a.stats.spike >= 2) vol.push(`volume is running ${a.stats.spike.toFixed(1)}× normal`);
  if (a.stats.squeeze) vol.push('Bollinger Bands are unusually tight, which often comes before a bigger move');
  out.push(vol.join('; ') + '.');
  out.push(`Overall the rules score this ${a.label.toLowerCase()} (${a.score > 0 ? '+' : ''}${a.score}).`);
  return out;
}
