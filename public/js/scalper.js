// MarketPilot Pro Scalper — an original, rules-based scalping checklist (not a copy of any proprietary indicator).
// Thresholds are starting points and should be validated in the Backtest lab before being relied on.
export const SCALPER_DEFAULTS = { rvol: 1.5, minRR: 2, maxStopAtr: 2, minStopAtr: 0.5, trailAtr: 2 };

const fmt = (x) => (x == null ? '—' : x.toFixed(x < 1 ? 4 : 2));

export function proScalper(d, deep, { htfTrend = 0, htfLabel = 'higher TF', cfg = {}, marketOpen = false } = {}) {
  cfg = { ...SCALPER_DEFAULTS, ...cfg };
  const bars = d.bars, a = d.analysis, s = a.series, L = bars.length - 1;
  if (!deep?.ok || L < 50) return { signal: 'WAIT', side: null, reasons: ['Not enough price history on this timeframe'], checks: [], notes: [], hypothetical: true };
  const x = deep.ext, price = bars[L].c, atrv = s.atr[L] || price * 0.01;
  const vw = s.vwap?.[L] ?? null;
  const anchor = vw ?? x.ema50[L] ?? s.sma50[L];
  const anchorName = vw != null ? 'VWAP' : 'EMA 50 (VWAP is intraday-only)';
  const rv = Math.max(x.rvol[L] || 0, x.rvol[L - 1] || 0);
  const rsi = s.rsi[L], hist = s.hist[L], adxv = x.adx[L];
  const within = (arr, k) => arr.filter((e) => e.i >= L - k);

  const pa = (side) => {
    const sgn = side === 'bull' ? 1 : -1;
    const bar = bars[L], prev = bars[L - 1];
    const momentumBar = side === 'bull' ? bar.c > bar.o && bar.c > prev.h : bar.c < bar.o && bar.c < prev.l;
    const pattern = a.events.some((e) => e.i >= L - 2 && e.dir === side && ['candle', 'breakout'].includes(e.kind));
    const struct = deep.ms.events.some((e) => e.i >= L - 5 && e.dir === side);
    return momentumBar || pattern || struct;
  };
  const flowConfirm = (side) => within(deep.sweeps, 5).some((e) => e.dir === side) || within(deep.abs.events, 5).some((e) => e.dir === side);

  const build = (side) => {
    const up = side === 'bull';
    return [
      { label: `Price ${up ? 'above' : 'below'} ${anchorName}`, pass: anchor != null && (up ? price > anchor : price < anchor), core: true },
      { label: `EMA 9 ${up ? 'above' : 'below'} EMA 21`, pass: s.ema9[L] != null && (up ? s.ema9[L] > s.ema21[L] : s.ema9[L] < s.ema21[L]), core: true },
      { label: `${htfLabel} trend ${up ? 'bullish' : 'bearish'}`, pass: up ? htfTrend > 0 : htfTrend < 0, core: true },
      { label: `Momentum (RSI ${rsi?.toFixed(0) ?? '—'}, MACD ${hist > 0 ? '+' : '−'})`, pass: rsi != null && hist != null && (up ? rsi > 50 && rsi < 75 && hist > 0 : rsi < 50 && rsi > 25 && hist < 0), core: true },
      { label: `Relative volume ${rv.toFixed(1)}× (needs ${cfg.rvol}×)`, pass: rv >= cfg.rvol, core: true },
      { label: 'Price action confirms', pass: pa(side), core: true },
      { label: 'Liquidity sweep or absorption (estimated)', pass: flowConfirm(side), core: false },
    ];
  };
  const cb = build('bull'), cs = build('bear');
  const nb = cb.filter((c) => c.core && c.pass).length, ns = cs.filter((c) => c.core && c.pass).length;
  let dir = null;
  if (nb >= 5 && cb[0].pass && cb[1].pass) dir = 'bull';
  else if (ns >= 5 && cs[0].pass && cs[1].pass) dir = 'bear';
  const side = dir || (nb >= ns ? 'bull' : 'bear');
  const sgn = side === 'bull' ? 1 : -1;

  // ---- levels
  // Entry zone: a 0.25-ATR pullback band from the current price (buy a dip / sell a pop rather than chase).
  const lo = side === 'bull' ? price - 0.25 * atrv : price;
  const hi = side === 'bull' ? price : price + 0.25 * atrv;
  const entry = (lo + hi) / 2;
  let swing = side === 'bull' ? Infinity : -Infinity;
  for (let j = L - 5; j <= L; j++) swing = side === 'bull' ? Math.min(swing, bars[j].l) : Math.max(swing, bars[j].h);
  swing -= sgn * 0.1 * atrv;
  const far = entry - sgn * cfg.maxStopAtr * atrv, near = entry - sgn * cfg.minStopAtr * atrv;
  const stop = side === 'bull' ? Math.min(near, Math.max(far, swing)) : Math.max(near, Math.min(far, swing));
  const risk = Math.abs(entry - stop);

  const ahead = (p) => p != null && Number.isFinite(p) && sgn * (p - entry) >= 0.5 * risk && Math.abs(p - entry) <= 6 * risk;
  const cands = [
    ...(side === 'bull' ? a.levels.resistance : a.levels.support).map((l) => l.price),
    ...deep.zones.filter((z) => z.type === (side === 'bull' ? 'supply' : 'demand')).map((z) => (side === 'bull' ? z.bottom : z.top)),
    ...(side === 'bull' ? [deep.sess.pdh, deep.sess.pmh, deep.sess.dayHigh, deep.vp?.vah] : [deep.sess.pdl, deep.sess.pml, deep.sess.dayLow, deep.vp?.val]),
    ...(a.fib?.levels || []).map((l) => l.price), ...deep.fibExt.map((l) => l.price),
  ].filter(ahead).sort((p, q) => sgn * (p - q));
  const tp1 = cands[0] ?? entry + sgn * 1.5 * risk;
  const tp2 = cands.find((p) => sgn * (p - tp1) >= 0.5 * risk) ?? entry + sgn * Math.max(2.5 * risk, Math.abs(tp1 - entry) + risk);
  const tp3 = cands.find((p) => sgn * (p - tp2) >= 0.5 * risk) ?? entry + sgn * Math.max(3.5 * risk, Math.abs(tp2 - entry) + risk);
  const rr = risk ? Math.abs(tp2 - entry) / risk : 0;

  // ---- WAIT reasons & notes
  const reasons = [], notes = [];
  if (!dir) reasons.push(`Conditions conflict or are incomplete (bullish ${nb}/6, bearish ${ns}/6 core checks)`);
  if (rv < cfg.rvol) reasons.push(`Low relative volume (${rv.toFixed(1)}× < ${cfg.rvol}×)`);
  if (adxv != null && adxv < 18) reasons.push(`Sideways / weak trend (ADX ${adxv.toFixed(0)})`);
  if (marketOpen && a.events.some((e) => e.i === L && e.kind === 'breakout')) reasons.push('Breakout is on a bar that has not closed yet (unconfirmed)');
  if (rr < cfg.minRR) reasons.push(`Risk-to-reward to TP2 is 1:${rr.toFixed(1)} (minimum 1:${cfg.minRR})`);
  const dollarPerBar = (s.volAvg[L] || 0) * price;
  if (deep.intraday && dollarPerBar < 100000) reasons.push('Thin liquidity on this timeframe');
  notes.push('Bid/ask spread is not available from free data — check it in your broker before entering.');
  if (!deep.intraday) notes.push('VWAP-based rules use EMA 50 on daily+ timeframes; the scalper is designed for 1m–15m.');

  const opt = (side === 'bull' ? cb : cs)[6].pass;
  const nCore = side === 'bull' ? nb : ns;
  const strength = Math.round(Math.min(100, (nCore / 6) * 70 + Math.min(15, Math.max(0, (rv - 1) * 10)) + (opt ? 15 : 0)));
  const signal = dir && !reasons.length ? (dir === 'bull' ? 'BUY' : 'SELL') : 'WAIT';
  return {
    signal, side, dir, strength, counts: { bull: nb, bear: ns },
    checks: side === 'bull' ? cb : cs, reasons, notes,
    entry: [Math.min(lo, hi), Math.max(lo, hi)], entryMid: entry, stop, tps: [tp1, tp2, tp3], rr, risk,
    trailDist: cfg.trailAtr * atrv, atr: atrv, anchor, anchorName, rvol: rv,
    invalidation: `${side === 'bull' ? 'Close below' : 'Close above'} ${fmt(stop)}, or a close back ${side === 'bull' ? 'below' : 'above'} ${anchorName.split(' ')[0]} (${fmt(anchor)})`,
    hypothetical: signal === 'WAIT',
  };
}
