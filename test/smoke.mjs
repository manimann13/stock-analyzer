// Live smoke test: hits the free data source through every API handler and runs the analysis + backtest engines.
import chart from '../api/chart.js';
import quotes from '../api/quotes.js';
import search from '../api/search.js';
import profile from '../api/profile.js';
import options from '../api/options.js';
import research from '../api/research.js';
import screener from '../api/screener.js';
import macro from '../api/macro.js';
import { deepAnalyze } from '../public/js/deep.js';
import { proScalper } from '../public/js/scalper.js';
import { evaluate } from '../public/js/signal.js';
import { optionsAnalytics } from '../public/js/options-math.js';
import { classifyHeadline, newsSummary } from '../public/js/news-sentiment.js';
import { resample } from '../api/_yahoo.js';
import { analyze, describe, detectEvents, computeSeries } from '../public/js/indicators.js';
import { eventStats, runStrategy, STRATEGIES, finalize } from '../public/js/backtest.js';

const call = (handler, query) => new Promise((resolve) => {
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; }, json(b) { resolve({ code: this.code, body: b }); } };
  handler({ query }, res);
});

let fail = 0;
const check = (ok, msg) => { if (!ok) { fail++; console.log('  ✗', msg); } };

const q = await call(quotes, { symbols: 'NVDA,ANT,SKHY,BADSYMBOLXYZ' });
console.log('quotes', q.code, q.body.quotes.map((x) => `${x.symbol}:${x.price ?? x.error}${x.ext ? ` (${x.ext.session} ${x.ext.price})` : ''}`).join(' '));
check(q.body.quotes[0].price > 0, 'NVDA quote has price');

for (const tf of ['1m', '5m', '15m', '1h', '1d']) {
  const r = await call(chart, { symbol: 'NVDA', interval: tf });
  if (r.code !== 200) { fail++; console.log(tf, 'FAIL', r.body); continue; }
  const bars = r.body.bars;
  const a = analyze(bars, { intraday: tf !== '1d', gmtoffset: r.body.gmtoffset });
  const kinds = {};
  for (const e of a.events) kinds[e.kind] = (kinds[e.kind] || 0) + 1;
  console.log(tf.padEnd(3), `${bars.length} bars`, `score ${a.score} (${a.label})`, JSON.stringify(kinds), a.formations.map((f) => `${f.name}/${f.state}`).join(',') || 'no formation');
  check(Number.isFinite(a.score), `${tf} score finite`);
  check(describe(a, { symbol: 'NVDA', tfLabel: tf }).length >= 3, `${tf} describe`);

  // No-lookahead check: events found on a truncated history must match events on the full history up to that point.
  const cut = bars.length - 40;
  const partial = detectEvents(bars.slice(0, cut), computeSeries(bars.slice(0, cut), { intraday: tf !== '1d', gmtoffset: r.body.gmtoffset }));
  const full = a.events.filter((e) => e.i < cut - 40 && e.i >= 21);
  const pk = new Set(partial.map((e) => `${e.i}|${e.name}`));
  const missing = full.filter((e) => !pk.has(`${e.i}|${e.name}`));
  check(missing.length === 0, `${tf} lookahead: ${missing.length} events differ, e.g. ${missing.slice(0, 3).map((e) => e.name)}`);

  const st = eventStats(bars, a.events);
  check(st.length > 0, `${tf} eventStats`);
}

const d = await call(chart, { symbol: 'MSFT', interval: '1d', range: '10y' });
console.log('10y daily bars', d.body.bars.length);
for (const k of Object.keys(STRATEGIES)) {
  const r = runStrategy(d.body.bars, k);
  console.log(`  ${k.padEnd(11)} trades ${String(r.count).padStart(3)}  strat ${r.totalRet.toFixed(1)}%  B&H ${r.bhRet.toFixed(1)}%  win ${r.winRate?.toFixed(0)}%  maxDD ${r.maxDD.toFixed(1)}%`);
  check(Number.isFinite(r.totalRet), `${k} finite`);
}
const es = eventStats(d.body.bars, analyze(d.body.bars, { intraday: false }).events).sort((a, b) => b.n - a.n)[0];
console.log('  most common daily pattern', es.name, es.n, finalize(es.h[10]));

const pr = await call(profile, { symbol: 'FAI' });
console.log('profile FAI', pr.code, pr.body.fund?.holdings?.length, 'holdings');
check(pr.code === 200 && pr.body.fund?.holdings?.length > 0, 'FAI holdings');
const s = await call(search, { q: 'anthropic' });
console.log('search anthropic →', s.body.quotes.slice(0, 2).map((x) => x.symbol));
check(s.body.quotes.some((x) => x.symbol === 'ANT'), 'search finds ANT');
const nw = await call(search, { q: 'NVDA', news: '5', quotes: '0' });
check(nw.body.news.length > 0, 'news');
const ext = await call(chart, { symbol: 'NVDA', interval: '5m', prepost: '1' });
check(ext.body.bars.some((b) => b.x), 'extended-hours bars flagged');
const bad = await call(chart, { symbol: 'NVDA', interval: '2m' });
check(bad.code === 400, 'bad interval rejected');

// ---- MarketPilot engines & endpoints
for (const tf of ['3m', '30m', '4h', '1w', '1mo']) {
  const r = await call(chart, { symbol: 'NVDA', interval: tf });
  check(r.code === 200 && r.body.bars.length > 20, `${tf} timeframe returns bars`);
}
const rs = resample([{ t: 34200, o: 1, h: 2, l: 0.5, c: 1.5, v: 10 }, { t: 34260, o: 1.5, h: 3, l: 1, c: 2, v: 5 }, { t: 34380, o: 2, h: 2.5, l: 1.8, c: 2.2, v: 1 }], 3, 0);
check(rs.length === 2 && rs[0].h === 3 && rs[0].v === 15 && rs[0].c === 2, 'resample aggregates 1m → 3m');

const d5 = (await call(chart, { symbol: 'NVDA', interval: '5m' })).body;
d5.analysis = analyze(d5.bars, { intraday: true, gmtoffset: d5.gmtoffset });
const deep = deepAnalyze(d5, '5m');
check(deep.ok && deep.ms.swings.length > 10 && ['bullish', 'bearish', 'sideways', 'consolidating'].some((x) => deep.ms.state.includes(x)), 'market structure');
check(deep.zones.every((z) => z.top >= z.bottom && z.strength >= 0 && z.strength <= 100), 'supply/demand zones well-formed');
check(deep.fvg.every((g) => g.top > g.bottom), 'fair value gaps well-formed');
check(deep.sweeps.every((e) => ['confirmed', 'potential'].includes(e.status)), 'sweeps labelled confirmed/potential');
check(deep.abs.events.every((e) => e.estimated === true), 'absorption always labelled estimated');
check(deep.vp && deep.vp.val <= deep.vp.poc && deep.vp.poc <= deep.vp.vah, 'volume profile POC inside value area');
const sc = proScalper(d5, deep, { htfTrend: 1 });
check(['BUY', 'SELL', 'WAIT'].includes(sc.signal) && sc.checks.length === 7, 'pro scalper output');
if (sc.risk) {
  const sgn = sc.side === 'bull' ? 1 : -1;
  check(sgn * (sc.entryMid - sc.stop) > 0 && sgn * (sc.tps[0] - sc.entryMid) > 0 && sgn * (sc.tps[1] - sc.tps[0]) > 0 && sgn * (sc.tps[2] - sc.tps[1]) > 0, 'scalper levels ordered stop < entry < TP1 < TP2 < TP3');
}
const ev = evaluate({ d: d5, deep, scalper: sc });
check(ev.quality >= 0 && ev.quality <= 100 && ev.coverage < 1, 'score bounded; missing categories lower coverage');
check(ev.categories.find((c) => c.key === 'options').available === false, 'missing options data is not fabricated');
check(ev.agents.some((a) => a.name === 'Risk Manager') && ev.agents.some((a) => a.name === 'Bearish Researcher'), 'bull/bear researchers + risk manager present');
const ev2 = evaluate({ d: d5, deep, scalper: { ...sc, risk: 1, rr: 0.5, side: 'bull' } });
check(ev2.signal === 'WAIT' && ev2.vetoes.some((v) => v.includes('reward')), 'risk manager vetoes poor R:R');

const oc = await call(options, { symbol: 'SPY' });
check(oc.code === 200 && oc.body.calls.length > 10, 'options chain');
const oa = optionsAnalytics(oc.body);
check(oa.maxPain > 0 && oa.pcVol > 0 && oa.expectedMove > 0, `options analytics (max pain ${oa.maxPain}, P/C ${oa.pcVol?.toFixed(2)})`);
const rr = await call(research, { symbol: 'MSFT' });
check(rr.code === 200 && rr.body.analyst.count > 0 && rr.body.analyst.actions.length > 0, 'analyst ratings & targets');
check(rr.body.insiders.tx.length > 0 && rr.body.institutions.holders.length > 0, 'insiders & institutions');
const sr = await call(screener, { ids: 'day_gainers,most_actives', count: '10' });
check(sr.code === 200 && sr.body.lists.day_gainers.quotes.length > 0, 'market screeners');
check(classifyHeadline({ title: 'Nvidia beats estimates, raises guidance', time: Date.now() / 1000 }).sentiment === 'bullish', 'headline classifier bullish');
check(classifyHeadline({ title: 'Company faces lawsuit, shares plunge', time: Date.now() / 1000 }).sentiment === 'bearish', 'headline classifier bearish');
check(newsSummary([]).count === 0, 'news summary empty-safe');
const bt = runStrategy(d.body.bars, 'pro_scalper', {});
check(Array.isArray(bt.trades) && bt.inSample && bt.outOfSample && typeof bt.count === 'number', 'pro scalper backtest with IS/OOS split');

const mc = await call(macro, {});
check(mc.code === 200 && mc.body.series.DGS2?.value > 0 && mc.body.series.CPIAUCSL?.value != null, 'FRED macro series (no key)');

console.log(fail ? `FAILED (${fail})` : 'OK');
process.exit(fail ? 1 : 0);
