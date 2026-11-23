// Live smoke test: hits the free data source through every API handler and runs the analysis + backtest engines.
import chart from '../api/chart.js';
import quotes from '../api/quotes.js';
import search from '../api/search.js';
import profile from '../api/profile.js';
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
  console.log(`  ${k.padEnd(11)} trades ${String(r.trades.length).padStart(3)}  strat ${r.totalRet.toFixed(1)}%  B&H ${r.bhRet.toFixed(1)}%  win ${r.winRate?.toFixed(0)}%  maxDD ${r.maxDD.toFixed(1)}%`);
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

console.log(fail ? `FAILED (${fail})` : 'OK');
process.exit(fail ? 1 : 0);
