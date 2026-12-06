// MarketPilot setup score: a configurable 100-point QUALITY score with direction computed separately,
// rule-based "analyst agents", and a risk manager that can veto. The score is NOT a probability of success.
export const CATEGORIES = {
  trend: { label: 'Trend & momentum', weight: 20 },
  structure: { label: 'Price action & structure', weight: 15 },
  zones: { label: 'Supply/demand & liquidity sweeps', weight: 15 },
  flow: { label: 'Absorption & order flow (estimated)', weight: 10 },
  volume: { label: 'Volume confirmation', weight: 10 },
  options: { label: 'Options activity', weight: 10 },
  news: { label: 'News & analyst sentiment', weight: 5 },
  fundamentals: { label: 'Fundamentals', weight: 5 },
  macro: { label: 'Market & macro conditions', weight: 5 },
  rr: { label: 'Risk-to-reward quality', weight: 5 },
};
export const DEFAULT_WEIGHTS = Object.fromEntries(Object.entries(CATEGORIES).map(([k, v]) => [k, v.weight]));
export const DEFAULT_THRESHOLDS = { strong: 70, normal: 50, minCoverage: 0.5, minNet: 0.15 };

const clamp = (x) => Math.max(0, Math.min(1, x));
const f2 = (x) => (x == null ? '—' : Math.abs(x) >= 1000 ? x.toFixed(0) : x.toFixed(2));
const pct = (x) => `${(x * 100).toFixed(0)}%`;

function cat() { return { available: true, estimated: false, bull: 0, bear: 0, ev: [] }; }

// ---------------------------------------------------------------- category scorers
function scoreTrend(d, deep) {
  const r = cat(), s = d.analysis.series, x = deep.ext, L = d.bars.length - 1, p = d.bars[L].c;
  const votes = [
    ['EMA 9 vs EMA 21', s.ema9[L], s.ema21[L]],
    ['Price vs EMA 50', p, x.ema50[L]],
    ['Price vs SMA 200', p, s.sma200[L]],
    ['SMA 50 vs SMA 200', s.sma50[L], s.sma200[L]],
    ['MACD histogram', s.hist[L], 0],
    ['RSI vs 50', s.rsi[L], 50],
  ].filter(([, a, b]) => a != null && b != null);
  if (!votes.length) return { ...r, available: false };
  let bull = 0;
  for (const [name, a, b] of votes) { const up = a > b; bull += up; r.ev.push({ side: up ? 'bull' : 'bear', text: `${name}: ${up ? 'bullish' : 'bearish'}` }); }
  r.bull = bull / votes.length; r.bear = 1 - r.bull;
  const ax = x.adx[L];
  if (ax != null) {
    if (ax < 20) { r.bull *= 0.6; r.bear *= 0.6; r.ev.push({ side: 'neutral', text: `ADX ${ax.toFixed(0)}: weak/no trend — trend votes discounted` }); }
    else r.ev.push({ side: x.pdi[L] > x.mdi[L] ? 'bull' : 'bear', text: `ADX ${ax.toFixed(0)}: trending (${x.pdi[L] > x.mdi[L] ? '+DI' : '−DI'} leads)` });
  }
  return r;
}

function scoreStructure(d, deep) {
  const r = cat(), L = d.bars.length - 1, ms = deep.ms;
  if (ms.state === 'bullish') { r.bull += 0.6; r.ev.push({ side: 'bull', text: 'Higher highs and higher lows' }); }
  else if (ms.state === 'bearish') { r.bear += 0.6; r.ev.push({ side: 'bear', text: 'Lower highs and lower lows' }); }
  else if (ms.state.startsWith('potential bullish')) { r.bull += 0.4; r.ev.push({ side: 'bull', text: 'Recent bullish change of character (possible reversal)' }); }
  else if (ms.state.startsWith('potential bearish')) { r.bear += 0.4; r.ev.push({ side: 'bear', text: 'Recent bearish change of character (possible reversal)' }); }
  else { r.bull += 0.15; r.bear += 0.15; r.ev.push({ side: 'neutral', text: `Structure is ${ms.state}` }); }
  const ev = ms.events.filter((e) => e.i >= L - 20).pop();
  if (ev) { r[ev.dir] += 0.3; r.ev.push({ side: ev.dir, text: `${ev.name} ${ev.dir === 'bull' ? 'up' : 'down'} ${L - ev.i} bars ago at ${f2(ev.level)}` }); }
  for (const e of d.analysis.events.filter((e) => e.kind === 'structure' && e.i >= L - 10)) { r[e.dir] += 0.3; r.ev.push({ side: e.dir, text: `${e.name} confirmed` }); }
  for (const fm of d.analysis.formations) if (fm.dir !== 'neutral') { r[fm.dir] += 0.15; r.ev.push({ side: fm.dir, text: `${fm.name} (${fm.state})` }); }
  r.bull = clamp(r.bull); r.bear = clamp(r.bear);
  return r;
}

function scoreZones(d, deep) {
  const r = cat(), L = d.bars.length - 1, p = d.bars[L].c, a = d.analysis.series.atr[L] || p * 0.01;
  for (const z of deep.zones) {
    const near = p >= z.bottom - 0.5 * a && p <= z.top + 0.5 * a;
    if (!near) continue;
    const side = z.type === 'demand' ? 'bull' : 'bear';
    r[side] += 0.5 * (z.strength / 100);
    r.ev.push({ side, text: `At ${z.status} ${z.type} zone ${f2(z.bottom)}–${f2(z.top)} (${z.pattern}, strength ${z.strength})` });
  }
  if (deep.ms.zone === 'discount') { r.bull += 0.15; r.ev.push({ side: 'bull', text: 'Price in discount half of the dealing range' }); }
  if (deep.ms.zone === 'premium') { r.bear += 0.15; r.ev.push({ side: 'bear', text: 'Price in premium half of the dealing range' }); }
  for (const sw of deep.sweeps.filter((e) => e.i >= L - 10)) {
    r[sw.dir] += sw.status === 'confirmed' ? 0.5 : 0.25;
    r.ev.push({ side: sw.dir, text: `${sw.status === 'confirmed' ? 'Confirmed' : 'Potential'} ${sw.dir === 'bull' ? 'sell-side' : 'buy-side'} liquidity sweep of ${sw.kind} (${f2(sw.level)})` });
  }
  r.bull = clamp(r.bull); r.bear = clamp(r.bear);
  return r;
}

function scoreFlow(d, deep) {
  const r = { ...cat(), estimated: true }, L = d.bars.length - 1;
  const recent = deep.abs.events.filter((e) => e.i >= L - 15);
  for (const e of recent) r[e.dir] += e.strength / 150;
  if (recent.length) r.ev.push(...recent.slice(-3).map((e) => ({ side: e.dir, text: `Estimated ${e.dir === 'bull' ? 'bullish' : 'bearish'} absorption at ${f2(e.price)} (${e.volRatio.toFixed(1)}× volume, small range)` })));
  else r.ev.push({ side: 'neutral', text: 'No absorption detected recently (estimate from OHLCV)' });
  r.bull = clamp(r.bull); r.bear = clamp(r.bear);
  return r;
}

function scoreVolume(d, deep) {
  const r = cat(), x = deep.ext, b = d.bars, L = b.length - 1;
  const rv = x.rvol[L] ?? x.rvol[L - 1];
  if (rv != null && rv >= 1.5) { const side = b[L].c >= b[L].o ? 'bull' : 'bear'; r[side] += 0.4; r.ev.push({ side, text: `Relative volume ${rv.toFixed(1)}× on a ${side === 'bull' ? 'up' : 'down'} bar` }); }
  if (L >= 20) { const up = x.obv[L] > x.obv[L - 20]; r[up ? 'bull' : 'bear'] += 0.3; r.ev.push({ side: up ? 'bull' : 'bear', text: `OBV ${up ? 'rising' : 'falling'} over 20 bars` }); }
  const m = x.mfi[L];
  if (m != null) { if (m > 60) { r.bull += 0.2; r.ev.push({ side: 'bull', text: `Money Flow Index ${m.toFixed(0)}` }); } else if (m < 40) { r.bear += 0.2; r.ev.push({ side: 'bear', text: `Money Flow Index ${m.toFixed(0)}` }); } }
  if (L >= 20) { const up = x.ad[L] > x.ad[L - 20]; r[up ? 'bull' : 'bear'] += 0.1; r.ev.push({ side: up ? 'bull' : 'bear', text: `Accumulation/Distribution ${up ? 'rising' : 'falling'}` }); }
  r.bull = clamp(r.bull); r.bear = clamp(r.bear);
  return r;
}

function scoreOptions(oa) {
  if (!oa) return { ...cat(), available: false };
  const r = cat();
  if (oa.pcVol != null) {
    if (oa.pcVol < 0.7) { r.bull += 0.5; r.ev.push({ side: 'bull', text: `Put/call volume ${oa.pcVol.toFixed(2)} (call-heavy)` }); }
    else if (oa.pcVol > 1.2) { r.bear += 0.5; r.ev.push({ side: 'bear', text: `Put/call volume ${oa.pcVol.toFixed(2)} (put-heavy)` }); }
    else r.ev.push({ side: 'neutral', text: `Put/call volume ${oa.pcVol.toFixed(2)} (balanced)` });
  }
  if (oa.pcOI != null) { if (oa.pcOI < 0.7) r.bull += 0.3; else if (oa.pcOI > 1.3) r.bear += 0.3; }
  const uc = oa.unusual.filter((u) => u.type === 'call').length, up = oa.unusual.filter((u) => u.type === 'put').length;
  if (uc > up) { r.bull += 0.2; r.ev.push({ side: 'bull', text: `${uc} call strikes with volume > 2× open interest` }); }
  if (up > uc) { r.bear += 0.2; r.ev.push({ side: 'bear', text: `${up} put strikes with volume > 2× open interest` }); }
  r.ev.push({ side: 'neutral', text: 'Call/put volume is activity, not proven positioning (could be selling or hedging)' });
  r.bull = clamp(r.bull); r.bear = clamp(r.bear);
  return r;
}

function scoreNews(research, news, price) {
  if (!research && !news) return { ...cat(), available: false };
  const r = cat(), now = Date.now() / 1000;
  if (news?.count) {
    if (news.avg > 0.2) { r.bull += 0.4; r.ev.push({ side: 'bull', text: `Headlines lean bullish (${news.bullish} bullish vs ${news.bearish} bearish, 7 days)` }); }
    else if (news.avg < -0.2) { r.bear += 0.4; r.ev.push({ side: 'bear', text: `Headlines lean bearish (${news.bearish} bearish vs ${news.bullish} bullish, 7 days)` }); }
    else r.ev.push({ side: 'neutral', text: 'Headlines mixed/neutral (keyword classifier)' });
  }
  const acts = (research?.analyst?.actions || []).filter((x) => now - x.t < 30 * 86400);
  const ups = acts.filter((x) => x.action === 'up' || x.ptAction === 'Raises').length, downs = acts.filter((x) => x.action === 'down' || x.ptAction === 'Lowers').length;
  if (ups > downs) { r.bull += 0.4; r.ev.push({ side: 'bull', text: `${ups} upgrades/target raises vs ${downs} downgrades/cuts (30 days)` }); }
  else if (downs > ups) { r.bear += 0.4; r.ev.push({ side: 'bear', text: `${downs} downgrades/target cuts vs ${ups} upgrades/raises (30 days)` }); }
  const mean = research?.analyst?.mean;
  if (mean && price) {
    const up = mean / price - 1;
    if (up > 0.2) { r.bull += 0.3; r.ev.push({ side: 'bull', text: `Consensus target ${f2(mean)} is ${pct(up)} above price` }); }
    else if (up < 0) { r.bear += 0.3; r.ev.push({ side: 'bear', text: `Price is above the consensus target ${f2(mean)}` }); }
  }
  r.bull = clamp(r.bull); r.bear = clamp(r.bear);
  return r;
}

function scoreFundamentals(research) {
  const f = research?.fundamentals;
  if (!f || research.type === 'ETF' || (f.revenueGrowth == null && f.profitMargin == null)) return { ...cat(), available: false };
  const r = cat(), add = (side, w, text) => { r[side] += w; r.ev.push({ side, text }); };
  if (f.revenueGrowth != null) f.revenueGrowth > 0.15 ? add('bull', 0.3, `Revenue growth ${pct(f.revenueGrowth)}`) : f.revenueGrowth < 0 && add('bear', 0.3, `Revenue shrinking ${pct(f.revenueGrowth)}`);
  if (f.profitMargin != null) f.profitMargin > 0.15 ? add('bull', 0.2, `Net margin ${pct(f.profitMargin)}`) : f.profitMargin < 0 && add('bear', 0.2, 'Unprofitable (negative net margin)');
  if (f.fcf != null) f.fcf > 0 ? add('bull', 0.2, 'Positive free cash flow') : add('bear', 0.2, 'Negative free cash flow');
  if (f.forwardPE && f.pe && f.forwardPE < f.pe) add('bull', 0.15, `Forward P/E ${f2(f.forwardPE)} below trailing ${f2(f.pe)} (earnings expected to grow)`);
  if (f.debtToEquity != null && f.debtToEquity > 200) add('bear', 0.2, `High debt/equity ${f2(f.debtToEquity)}`);
  if (f.peg != null && f.peg > 0) f.peg < 1.5 ? add('bull', 0.15, `PEG ${f2(f.peg)}`) : f.peg > 3 && add('bear', 0.15, `PEG ${f2(f.peg)} (expensive vs growth)`);
  r.bull = clamp(r.bull); r.bear = clamp(r.bear);
  return r;
}

function scoreMacro(market) {
  if (!market) return { ...cat(), available: false };
  const r = cat();
  if (market.spyAbove50 != null) { const s = market.spyAbove50 ? 'bull' : 'bear'; r[s] += 0.4; r.ev.push({ side: s, text: `S&P 500 (SPY) ${market.spyAbove50 ? 'above' : 'below'} its 50-day average` }); }
  if (market.vix != null) { if (market.vix < 18) { r.bull += 0.3; r.ev.push({ side: 'bull', text: `VIX ${market.vix.toFixed(1)} (calm)` }); } else if (market.vix > 25) { r.bear += 0.3; r.ev.push({ side: 'bear', text: `VIX ${market.vix.toFixed(1)} (stressed)` }); } else r.ev.push({ side: 'neutral', text: `VIX ${market.vix.toFixed(1)}` }); }
  const mc = market.macro;
  if (mc) {
    const v = (id) => (mc[id] && !mc[id].error ? mc[id] : null);
    const curve = v('T10Y2Y'), cpi = v('CPIAUCSL'), un = v('UNRATE'), pay = v('PAYEMS');
    if (curve?.value != null && curve.value < 0) { r.bear += 0.15; r.ev.push({ side: 'bear', text: `Yield curve inverted (10y−2y ${curve.value.toFixed(2)})` }); }
    if (cpi?.trend != null) { if (cpi.trend > 0.3) { r.bear += 0.15; r.ev.push({ side: 'bear', text: `Inflation re-accelerating (CPI ${cpi.value.toFixed(1)}% y/y, +${cpi.trend.toFixed(1)} in 3 mo)` }); } else if (cpi.trend < -0.3) { r.bull += 0.15; r.ev.push({ side: 'bull', text: `Inflation cooling (CPI ${cpi.value.toFixed(1)}% y/y)` }); } }
    if (un?.trend != null && un.trend >= 0.3) { r.bear += 0.2; r.ev.push({ side: 'bear', text: `Unemployment rising (${un.value.toFixed(1)}%, +${un.trend.toFixed(1)} in 3 mo)` }); }
    if (pay?.value != null && pay.value < 0) { r.bear += 0.1; r.ev.push({ side: 'bear', text: `Payrolls fell ${Math.abs(pay.value).toFixed(0)}k last month` }); }
  }
  if (market.composite != null) { if (market.composite > 60) r.bull += 0.3; else if (market.composite < 40) r.bear += 0.3; r.ev.push({ side: market.composite > 60 ? 'bull' : market.composite < 40 ? 'bear' : 'neutral', text: `Market mood composite ${market.composite.toFixed(0)}/100` }); }
  r.bull = clamp(r.bull); r.bear = clamp(r.bear);
  return r;
}

function scoreRR(sc, minRR) {
  if (!sc?.risk) return { ...cat(), available: false };
  const r = cat(), v = sc.rr >= 3 ? 0.9 : sc.rr >= minRR ? 0.6 : sc.rr >= 1.5 ? 0.3 : 0;
  r[sc.side] = v;
  r.ev.push({ side: v ? sc.side : 'neutral', text: `Planned trade R:R 1:${sc.rr.toFixed(1)} to TP2 (${sc.side === 'bull' ? 'long' : 'short'})` });
  return r;
}

// ---------------------------------------------------------------- main
export function evaluate({ d, deep, scalper, optionsA, research, news, market, liquidity, weights = DEFAULT_WEIGHTS, thresholds = DEFAULT_THRESHOLDS, risk = {} }) {
  const minRR = risk.minRR ?? 2;
  if (!deep?.ok) return { signal: 'WAIT', quality: 0, coverage: 0, direction: null, categories: [], vetoes: ['Not enough price history'], warnings: [], agents: [], bullCase: [], bearCase: [], confidence: 'Low' };
  const price = d.bars[d.bars.length - 1].c;
  const raw = {
    trend: scoreTrend(d, deep), structure: scoreStructure(d, deep), zones: scoreZones(d, deep), flow: scoreFlow(d, deep),
    volume: scoreVolume(d, deep), options: scoreOptions(optionsA), news: scoreNews(research, news, price),
    fundamentals: scoreFundamentals(research), macro: scoreMacro(market), rr: scoreRR(scalper, minRR),
  };
  const categories = Object.entries(raw).map(([key, c]) => ({ key, label: CATEGORIES[key].label, weight: weights[key] ?? CATEGORIES[key].weight, ...c }));
  const totalW = categories.reduce((a, c) => a + c.weight, 0) || 1;
  const avail = categories.filter((c) => c.available);
  const W = avail.reduce((a, c) => a + c.weight, 0);
  const B = avail.reduce((a, c) => a + c.weight * c.bull, 0), S = avail.reduce((a, c) => a + c.weight * c.bear, 0);
  const dirScore = W ? (B - S) / W : 0;
  const direction = dirScore > 0 ? 'bull' : dirScore < 0 ? 'bear' : null;
  for (const c of categories) {
    const own = direction === 'bear' ? c.bear : c.bull, opp = direction === 'bear' ? c.bull : c.bear;
    c.points = c.available ? Math.max(0, own - 0.5 * opp) * c.weight : 0;
  }
  const quality = Math.round((categories.reduce((a, c) => a + c.points, 0) / totalW) * 100);
  const coverage = W / totalW;

  // ---- risk manager
  const vetoes = [], warnings = [];
  const L = d.bars.length - 1, s = d.analysis.series;
  if (coverage < thresholds.minCoverage) vetoes.push(`Data coverage ${pct(coverage)} is below ${pct(thresholds.minCoverage)}`);
  if (scalper?.risk && scalper.rr < minRR) vetoes.push(`Risk-to-reward 1:${scalper.rr.toFixed(1)} is below the 1:${minRR} filter`);
  if (liquidity?.avgDollarVol != null && liquidity.avgDollarVol < 5e6) vetoes.push(`Low liquidity (≈$${(liquidity.avgDollarVol / 1e6).toFixed(1)}M traded per day)`);
  if (d.marketOpen && Date.now() / 1000 - d.marketTime > 30 * 60) vetoes.push('Quote is more than 30 minutes old while the market is open (stale data)');
  const nextE = (research?.earnings?.next || []).filter((t) => t > Date.now() / 1000 - 86400).sort()[0];
  if (nextE) { const days = (nextE - Date.now() / 1000) / 86400; if (days < 3) warnings.push(`Earnings in ${Math.max(0, days).toFixed(1)} days — overnight gap risk`); }
  const atrPct = (s.atr[L] / d.bars[L].c) * 100;
  if (deep.intraday ? atrPct > 1.5 : atrPct > 6) warnings.push(`Very volatile: typical bar range ${atrPct.toFixed(1)}%`);
  warnings.push('Bid/ask spread unknown from free data — check your broker quote');
  if (!d.marketOpen && deep.intraday) warnings.push('Market is closed — intraday levels may gap at the next open');

  let signal = 'WAIT', why = '';
  if (vetoes.length) why = 'Risk manager rejected the setup';
  else if (Math.abs(dirScore) < thresholds.minNet) why = 'Bullish and bearish evidence roughly cancel out';
  else if (quality >= thresholds.strong) signal = direction === 'bull' ? 'STRONG BUY' : 'STRONG SELL';
  else if (quality >= thresholds.normal) signal = direction === 'bull' ? 'BUY' : 'SELL';
  else why = 'Setup quality below the action threshold';
  const confidence = coverage >= 0.8 && Math.abs(dirScore) >= 0.35 ? 'High' : coverage >= 0.6 && Math.abs(dirScore) >= 0.2 ? 'Medium' : 'Low';

  const allEv = categories.filter((c) => c.available).flatMap((c) => c.ev.map((e) => ({ ...e, cat: c.label, w: c.weight })));
  const bullCase = allEv.filter((e) => e.side === 'bull').sort((a, b) => b.w - a.w).slice(0, 7);
  const bearCase = allEv.filter((e) => e.side === 'bear').sort((a, b) => b.w - a.w).slice(0, 7);

  const say = (key) => {
    const c = raw[key];
    if (!c.available) return 'No data available for this check.';
    const lean = c.bull - c.bear > 0.15 ? 'leans bullish' : c.bear - c.bull > 0.15 ? 'leans bearish' : 'is mixed';
    return `${lean[0].toUpperCase() + lean.slice(1)}: ${c.ev.slice(0, 4).map((e) => e.text).join('; ')}.`;
  };
  const agents = [
    { name: 'Technical Analyst', text: say('trend') },
    { name: 'Price Action Analyst', text: `${say('structure')} ${say('zones')}` },
    { name: 'Volume Analyst', text: say('volume') },
    { name: 'Order Flow Analyst', text: `${say('flow')} (OHLCV estimate — no tick or bid/ask data.)` },
    { name: 'Options Analyst', text: say('options') },
    { name: 'News & Ratings Analyst', text: say('news') },
    { name: 'Fundamental Analyst', text: say('fundamentals') },
    { name: 'Macro Analyst', text: say('macro') },
    { name: 'Quantitative Analyst', text: 'Correlated indicators are grouped (e.g. six trend votes share one 20-point bucket) so they are not counted as independent evidence. Thresholds are uncalibrated until backtested.' },
    { name: 'Bullish Researcher', text: bullCase.length ? bullCase.map((e) => e.text).join('; ') + '.' : 'Finds little bullish evidence.' },
    { name: 'Bearish Researcher', text: bearCase.length ? bearCase.map((e) => e.text).join('; ') + '.' : 'Finds little bearish evidence.' },
    { name: 'Risk Manager', text: vetoes.length ? `REJECTS: ${vetoes.join('; ')}.` : `Approves for review. ${warnings.slice(0, 2).join('; ')}.` },
    { name: 'Final Decision', text: `${signal}${why ? ` — ${why}` : ''}. Quality ${quality}/100, direction ${direction ? (direction === 'bull' ? 'bullish' : 'bearish') : 'none'}, confidence ${confidence.toLowerCase()}. Manual approval required.` },
  ];

  return { signal, why, quality, direction, dirScore, coverage, confidence, categories, vetoes, warnings, bullCase, bearCase, agents };
}

// Scores from the per-timeframe momentum score (−100…100) grouped by trading style.
export function horizons(scanRow = {}, research) {
  const groups = [
    ['Scalping', ['1m', '3m', '5m']], ['Day trading', ['15m', '30m', '1h']], ['Swing trading', ['4h', '1d']], ['Long-term investing', ['1w', '1mo']],
  ];
  return groups.map(([name, tfs]) => {
    const sc = tfs.map((t) => scanRow[t]).filter((x) => x && x.label !== 'Not enough data').map((x) => x.score);
    if (!sc.length) return { name, tfs, view: 'not loaded', avg: null };
    const avg = sc.reduce((a, b) => a + b, 0) / sc.length;
    const mixed = sc.some((x) => x >= 15) && sc.some((x) => x <= -15);
    let view = mixed ? 'mixed' : avg >= 15 ? 'bullish' : avg <= -15 ? 'bearish' : 'neutral';
    if (name === 'Long-term investing' && research?.fundamentals?.revenueGrowth != null) view += research.fundamentals.revenueGrowth > 0.1 ? ' · growing business' : research.fundamentals.revenueGrowth < 0 ? ' · shrinking revenue' : '';
    return { name, tfs, view, avg: Math.round(avg) };
  });
}
