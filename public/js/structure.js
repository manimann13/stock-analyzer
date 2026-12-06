// Price action & market structure engine (pure functions, no DOM).
// Everything here is derived from OHLCV bars. Zones, order blocks and absorption are *price/volume heuristics* —
// they do not prove institutional activity and must be labelled as estimates in the UI.
import { pivots } from './indicators.js';

const K = 3; // pivot strength: a swing needs K bars on each side, so it is confirmed K bars later

// ---------------------------------------------------------------- market structure
export function marketStructure(bars, atrArr) {
  const n = bars.length;
  const { highs, lows } = pivots(bars, K, 0);
  const swings = [...highs.map((p) => ({ ...p, type: 'H' })), ...lows.map((p) => ({ ...p, type: 'L' }))].sort((a, b) => a.i - b.i);
  let lastH = null, lastL = null;
  for (const s of swings) {
    if (s.type === 'H') { s.label = lastH ? (s.p > lastH.p ? 'HH' : 'LH') : 'H'; lastH = s; }
    else { s.label = lastL ? (s.p > lastL.p ? 'HL' : 'LL') : 'L'; lastL = s; }
  }

  // Walk forward: a close beyond the last *confirmed* swing = BOS (with trend) or CHoCH (against trend).
  const events = [];
  let trend = 0, si = 0, curH = null, curL = null, hBroken = false, lBroken = false;
  for (let j = 0; j < n; j++) {
    while (si < swings.length && swings[si].i + K <= j) {
      const s = swings[si++];
      if (s.type === 'H') { curH = s; hBroken = false; } else { curL = s; lBroken = false; }
    }
    const c = bars[j].c, a = atrArr[j] || 0;
    const strong = Math.abs(bars[j].c - bars[j].o) >= a; // displacement candle
    if (curH && !hBroken && c > curH.p) {
      const name = trend === -1 ? (strong ? 'MSS' : 'CHoCH') : 'BOS';
      events.push({ i: j, t: bars[j].t, name, dir: 'bull', level: curH.p, from: curH.i });
      trend = 1; hBroken = true;
    }
    if (curL && !lBroken && c < curL.p) {
      const name = trend === 1 ? (strong ? 'MSS' : 'CHoCH') : 'BOS';
      events.push({ i: j, t: bars[j].t, name, dir: 'bear', level: curL.p, from: curL.i });
      trend = -1; lBroken = true;
    }
  }

  const hs = swings.filter((s) => s.type === 'H').slice(-2), ls = swings.filter((s) => s.type === 'L').slice(-2);
  let state = 'sideways';
  if (hs.length === 2 && ls.length === 2) {
    if (hs[1].p > hs[0].p && ls[1].p > ls[0].p) state = 'bullish';
    else if (hs[1].p < hs[0].p && ls[1].p < ls[0].p) state = 'bearish';
    else if (hs[1].p < hs[0].p && ls[1].p > ls[0].p) state = 'consolidating';
  }
  const lastEv = events[events.length - 1];
  if (lastEv && ['CHoCH', 'MSS'].includes(lastEv.name) && n - 1 - lastEv.i <= 15) state = `potential ${lastEv.dir === 'bull' ? 'bullish' : 'bearish'} reversal`;

  const hi = hs[hs.length - 1]?.p, lo = ls[ls.length - 1]?.p;
  const range = hi != null && lo != null && hi > lo ? { hi, lo, eq: (hi + lo) / 2 } : null;
  const price = bars[n - 1]?.c;
  return {
    swings, events, trend, state, range,
    zone: range ? (price > range.eq ? 'premium' : 'discount') : null,
  };
}

// ---------------------------------------------------------------- session & period levels
export function sessionLevels(bars, gmtoffset = 0) {
  if (!bars.length) return {};
  const day = (b) => Math.floor((b.t + gmtoffset) / 86400);
  const lastDay = day(bars[bars.length - 1]);
  const today = bars.filter((b) => day(b) === lastDay);
  const prevDayN = [...bars].reverse().find((b) => day(b) < lastDay && !b.x);
  const prev = prevDayN ? bars.filter((b) => day(b) === day(prevDayN) && !b.x) : [];
  const reg = today.filter((b) => !b.x), pre = today.filter((b) => b.x && reg.length && b.t < reg[0].t);
  const ext = (arr) => (arr.length ? { h: Math.max(...arr.map((b) => b.h)), l: Math.min(...arr.map((b) => b.l)) } : null);
  const orb = (mins) => reg.length ? ext(reg.filter((b) => b.t < reg[0].t + mins * 60)) : null;
  return {
    pdh: prev.length ? ext(prev).h : null, pdl: prev.length ? ext(prev).l : null, pdc: prev.length ? prev[prev.length - 1].c : null,
    pmh: ext(pre)?.h ?? null, pml: ext(pre)?.l ?? null,
    orb15: orb(15), orb30: orb(30),
    dayHigh: ext(reg)?.h ?? null, dayLow: ext(reg)?.l ?? null,
  };
}

// From daily bars: this/previous week and month highs & lows.
export function periodLevels(daily) {
  if (!daily?.length) return {};
  const wk = (t) => Math.floor((t / 86400 + 3) / 7); // weeks starting Monday
  const mo = (t) => { const d = new Date(t * 1000); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
  const grab = (keyFn, k) => { const xs = daily.filter((b) => keyFn(b.t) === k); return xs.length ? { h: Math.max(...xs.map((b) => b.h)), l: Math.min(...xs.map((b) => b.l)) } : null; };
  const last = daily[daily.length - 1].t;
  return { week: grab(wk, wk(last)), prevWeek: grab(wk, wk(last) - 1), month: grab(mo, mo(last)), prevMonth: grab(mo, mo(last) - 1) };
}

export function fibExtensions(fib) {
  if (!fib) return [];
  const span = fib.high - fib.low;
  return [1.272, 1.618, 2].map((r) => ({ r, price: fib.up ? fib.low + span * r : fib.high - span * r }));
}

// ---------------------------------------------------------------- supply & demand zones
export function supplyDemandZones(bars, atrArr, volAvg, { lookback = 400, max = 8 } = {}) {
  const n = bars.length, start = Math.max(6, n - lookback), zones = [];
  for (let b = start; b < n - 2; b++) {
    const a = atrArr[b];
    if (!a) continue;
    for (let len = 1; len <= 3; len++) {
      const s = b - len + 1;
      if (s < 4) break;
      let small = true, top = -Infinity, bot = Infinity;
      for (let j = s; j <= b; j++) { if (bars[j].h - bars[j].l > 0.9 * a) small = false; top = Math.max(top, bars[j].h); bot = Math.min(bot, bars[j].l); }
      if (!small) continue;
      let up = 0, dn = 0, outEnd = b;
      for (let j = b + 1; j <= Math.min(n - 1, b + 3); j++) { up = Math.max(up, bars[j].c - top); dn = Math.max(dn, bot - bars[j].c); outEnd = j; }
      const legIn = bars[s - 1].c - bars[Math.max(0, s - 4)].c;
      let type = null;
      if (up >= 1.2 * a && up > dn) type = 'demand'; else if (dn >= 1.2 * a && dn > up) type = 'supply';
      if (!type) continue;
      const pattern = type === 'demand' ? (legIn >= 0 ? 'Rally-Base-Rally' : 'Drop-Base-Rally') : (legIn <= 0 ? 'Drop-Base-Drop' : 'Rally-Base-Drop');
      let outVol = 0;
      for (let j = b + 1; j <= outEnd; j++) outVol += bars[j].v / (volAvg[j] || bars[j].v || 1);
      zones.push({ type, pattern, top, bottom: bot, i: s, t: bars[s].t, formed: outEnd, impulse: Math.max(up, dn) / a, outVol: outVol / Math.max(1, outEnd - b) });
      break;
    }
  }
  // Track tests and breaks after formation.
  for (const z of zones) {
    z.tests = 0; z.status = 'fresh';
    let inside = false;
    for (let j = z.formed + 1; j < n; j++) {
      const touch = z.type === 'demand' ? bars[j].l <= z.top : bars[j].h >= z.bottom;
      const broken = z.type === 'demand' ? bars[j].c < z.bottom : bars[j].c > z.top;
      if (broken) { z.status = 'broken'; z.brokenAt = j; break; }
      if (touch && !inside) { z.tests++; inside = true; } else if (!touch) inside = false;
    }
    if (z.status !== 'broken' && z.tests) z.status = 'tested';
    const recency = 1 - Math.min(1, (n - z.i) / lookback);
    z.strength = Math.round(Math.min(40, z.impulse * 12) + Math.min(25, z.outVol * 10) + (z.status === 'fresh' ? 25 : Math.max(0, 15 - z.tests * 5)) + recency * 10);
  }
  const live = zones.filter((z) => z.status !== 'broken').sort((x, y) => y.strength - x.strength);
  const kept = [];
  for (const z of live) if (!kept.some((k) => k.type === z.type && z.bottom <= k.top && z.top >= k.bottom)) kept.push(z);
  return kept.slice(0, max);
}

// ---------------------------------------------------------------- order blocks, breakers, FVGs
export function orderBlocks(bars, structure, { max = 4 } = {}) {
  const out = [], n = bars.length;
  for (const ev of structure.events.filter((e) => e.name !== 'BOS' || true).slice(-20)) {
    const wantBear = ev.dir === 'bull'; // bullish OB = last down candle before the bullish break
    let k = -1;
    for (let j = ev.i - 1; j >= Math.max(0, ev.from - 2); j--) if (wantBear ? bars[j].c < bars[j].o : bars[j].c > bars[j].o) { k = j; break; }
    if (k < 0) continue;
    const ob = { type: ev.dir === 'bull' ? 'bullish' : 'bearish', top: bars[k].h, bottom: bars[k].l, i: k, t: bars[k].t, by: ev.name, status: 'active' };
    for (let j = ev.i + 1; j < n; j++) {
      if (ob.type === 'bullish' && bars[j].c < ob.bottom) { ob.status = 'breaker'; ob.flippedAt = j; break; }
      if (ob.type === 'bearish' && bars[j].c > ob.top) { ob.status = 'breaker'; ob.flippedAt = j; break; }
    }
    out.push(ob);
  }
  return out.slice(-max);
}

export function fairValueGaps(bars, atrArr, { lookback = 200, max = 6 } = {}) {
  const n = bars.length, out = [];
  for (let i = Math.max(2, n - lookback); i < n; i++) {
    const a = atrArr[i] || 0, p2 = bars[i - 2], b = bars[i];
    let g = null;
    if (b.l > p2.h && b.l - p2.h >= 0.2 * a) g = { type: 'bullish', top: b.l, bottom: p2.h };
    if (b.h < p2.l && p2.l - b.h >= 0.2 * a) g = { type: 'bearish', top: p2.l, bottom: b.h };
    if (!g) continue;
    g.i = i - 1; g.t = bars[i - 1].t; g.filled = false;
    for (let j = i + 1; j < n; j++) {
      if (g.type === 'bullish' && bars[j].l <= g.bottom) { g.filled = true; break; }
      if (g.type === 'bearish' && bars[j].h >= g.top) { g.filled = true; break; }
    }
    out.push(g);
  }
  return out.filter((g) => !g.filled).slice(-max);
}

// ---------------------------------------------------------------- liquidity sweeps
// Bullish: price trades below a significant low (sell-side liquidity) and closes back above it.
// "confirmed" needs a follow-through close and above-average volume; otherwise "potential".
export function liquiditySweeps(bars, atrArr, volAvg, sess = {}, { lookback = 150 } = {}) {
  const n = bars.length;
  const { highs, lows } = pivots(bars, K, Math.max(0, n - lookback - 100));
  const levels = [];
  const tolAt = (i) => Math.max(0.15 * (atrArr[i] || 0), bars[i].c * 0.001);
  const addPivots = (arr, side) => arr.forEach((p, idx) => {
    const eq = arr.slice(Math.max(0, idx - 6), idx).some((q) => Math.abs(q.p - p.p) <= tolAt(p.i));
    levels.push({ side, p: p.p, from: p.i + K, kind: eq ? (side === 'high' ? 'equal highs' : 'equal lows') : (side === 'high' ? 'swing high' : 'swing low'), swept: false });
  });
  addPivots(highs, 'high'); addPivots(lows, 'low');
  if (sess.pdh) levels.push({ side: 'high', p: sess.pdh, from: 0, kind: 'previous day high', swept: false, session: true });
  if (sess.pdl) levels.push({ side: 'low', p: sess.pdl, from: 0, kind: 'previous day low', swept: false, session: true });
  if (sess.pmh) levels.push({ side: 'high', p: sess.pmh, from: 0, kind: 'premarket high', swept: false, session: true });
  if (sess.pml) levels.push({ side: 'low', p: sess.pml, from: 0, kind: 'premarket low', swept: false, session: true });

  const events = [];
  for (let j = Math.max(1, n - lookback); j < n; j++) {
    const b = bars[j], vr = volAvg[j] ? b.v / volAvg[j] : 1;
    for (const L of levels) {
      if (L.swept || L.from >= j) continue;
      if (L.session && j < n - 400) continue;
      const bull = L.side === 'low' && b.l < L.p && b.c > L.p;
      const bear = L.side === 'high' && b.h > L.p && b.c < L.p;
      if (!bull && !bear) {
        if ((L.side === 'low' && b.c < L.p) || (L.side === 'high' && b.c > L.p)) L.swept = true; // clean break, not a sweep
        continue;
      }
      L.swept = true;
      const nx = bars[j + 1];
      const follow = nx ? (bull ? nx.c > b.c : nx.c < b.c) : false;
      events.push({ i: j, t: b.t, dir: bull ? 'bull' : 'bear', level: L.p, kind: L.kind, volRatio: vr, status: follow && vr >= 1.2 ? 'confirmed' : 'potential' });
    }
  }
  return events;
}

// ---------------------------------------------------------------- estimated absorption (OHLCV only)
// High effort (volume) with little result (range) at an extreme suggests passive orders absorbing aggression.
// Without tick-level bid/ask data this is an ESTIMATE, never verified order flow.
export function absorption(bars, atrArr, volAvg, { lookback = 200, minVol = 1.8, maxRange = 0.7 } = {}) {
  const n = bars.length, out = [];
  for (let j = Math.max(10, n - lookback); j < n; j++) {
    const b = bars[j], a = atrArr[j], va = volAvg[j];
    if (!a || !va || !b.v) continue;
    const vr = b.v / va, rr = (b.h - b.l) / a;
    if (vr < minVol || rr > maxRange) continue;
    const range = b.h - b.l || 1e-9, lw = Math.min(b.o, b.c) - b.l, uw = b.h - Math.max(b.o, b.c);
    let lo = Infinity, hi = -Infinity;
    for (let k = j - 10; k < j; k++) { lo = Math.min(lo, bars[k].l); hi = Math.max(hi, bars[k].h); }
    let dir = null;
    if (b.l <= lo + 0.3 * a || (lw > uw * 1.5 && (b.c - b.l) / range > 0.5)) dir = 'bull';
    if (b.h >= hi - 0.3 * a || (uw > lw * 1.5 && (b.h - b.c) / range > 0.5)) dir = dir === 'bull' ? null : 'bear';
    if (!dir) continue;
    out.push({ i: j, t: b.t, dir, price: dir === 'bull' ? b.l + lw / 2 : b.h - uw / 2, volume: b.v, volRatio: vr, rangeRatio: rr, strength: Math.round(Math.min(100, (vr / Math.max(rr, 0.15)) * 12)), estimated: true });
  }
  // Repeated absorption around the same price → zone.
  const zones = [];
  for (const e of out) {
    const a = atrArr[e.i] || 0;
    const z = zones.find((z) => z.dir === e.dir && Math.abs(z.price - e.price) <= 0.5 * a);
    if (z) { z.count++; z.price = (z.price * (z.count - 1) + e.price) / z.count; z.volume += e.volume; } else zones.push({ dir: e.dir, price: e.price, count: 1, volume: e.volume });
  }
  return { events: out, zones: zones.filter((z) => z.count >= 2) };
}
