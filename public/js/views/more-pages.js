// More → Daily report, Data sources & limitations, Signal engine settings.
import { $, esc, state, save, nav, TF_LABEL, REFRESH_OPTIONS, tickers, fmtPx, fmtPct, clsOf, getChart, getQuotesFor, getScreeners, getResearch, getMarketCtx, pool, download, toast, copyText, marketSession } from '../core.js';
import { deepAnalyze } from '../deep.js';
import { proScalper } from '../scalper.js';
import { evaluate, CATEGORIES, DEFAULT_WEIGHTS, DEFAULT_THRESHOLDS } from '../signal.js';
import { SCALPER_DEFAULTS } from '../scalper.js';
import { INDICES, SECTORS } from './market.js';

// ---------------------------------------------------------------- data sources & limitations
export function renderSources(el) {
  const row = (what, status, how) => `<tr><td>${what}</td><td><span class="chip sm ${status === 'Live (free)' ? 'bull' : status === 'Estimated' ? '' : 'bear'}">${status}</span></td><td class="small">${how}</td></tr>`;
  el.innerHTML = `
    <div class="section-head"><h2>Data sources & limitations</h2></div>
    <div class="card"><h2>What works now (free, no keys)</h2><div class="scan-wrap"><table class="tbl">
      ${row('Prices & charts (1m–monthly, pre/after-hours)', 'Live (free)', 'Yahoo Finance via our /api — unofficial and may be delayed; every chart shows its “as of” time')}
      ${row('Indicators, patterns, structure, zones, sweeps', 'Live (free)', 'Calculated in your browser from OHLCV bars')}
      ${row('Pro Scalper, 100-pt score, analyst agents, risk manager', 'Live (free)', 'Rule-based, transparent; thresholds uncalibrated until backtested')}
      ${row('Options chains, put/call, IV, max pain, expected move', 'Live (free)', 'Yahoo options chain (delayed snapshot)')}
      ${row('Analyst ratings & price-target changes', 'Live (free)', 'Per ticker (firm, prior → new target, date)')}
      ${row('Insiders (Form 4), institutions (13F), short interest', 'Live (free)', 'Delayed by filing rules: Form 4 ≈2 days, 13F up to ~45 days, short interest bi-monthly')}
      ${row('Fundamentals & valuation', 'Live (free)', 'Margins, growth, FCF, debt, P/E, PEG, P/S, EV/EBITDA')}
      ${row('News + sentiment', 'Live (free)', 'Headlines from Yahoo; sentiment is a keyword classifier')}
      ${row('Market movers, sector rotation, breadth, mood', 'Live (free)', 'Yahoo screeners; breadth from a 100-stock large-cap sample')}
      ${row('Macro: 2y/10y yields, curve, Fed funds, CPI, core PCE, PPI, unemployment, payrolls, claims, retail sales, sentiment, GDP', 'Live (free)', 'FRED public CSV (latest published values; no key needed)')}
      ${row('Backtests, paper trading, alerts', 'Live (free)', 'Run in the browser; alerts only while the app is open')}
    </table></div></div>
    <div class="card"><h2>Estimated (labelled as estimates in the app)</h2><div class="scan-wrap"><table class="tbl">
      ${row('Absorption bubbles', 'Estimated', 'High volume + small range at extremes, from OHLCV. Verified absorption needs tick + bid/ask data')}
      ${row('Volume profile / POC / VAH / VAL', 'Estimated', 'Each bar’s volume spread across its range (approximation of tick data)')}
      ${row('Gamma exposure (GEX)', 'Estimated', 'Black-Scholes gamma × open interest, assuming dealers long calls / short puts')}
      ${row('Supply/demand zones, order blocks', 'Estimated', 'Price-based heuristics — not proof of institutional orders')}
      ${row('Market mood composite', 'Estimated', 'MarketPilot’s own blend (VIX, momentum, stocks vs bonds, breadth, SPY put/call)')}
    </table></div></div>
    <div class="card"><h2>Needs an account or API key</h2><div class="scan-wrap"><table class="tbl">
      ${row('Economic release calendar (upcoming CPI, jobs, GDP, Fed dates)', 'Free key', '<b>FRED API key</b> (free signup at fred.stlouisfed.org)')}
      ${row('AI-written multi-agent analysis & daily report', 'Paid key', '<b>Anthropic API key</b> (pay per use)')}
      ${row('Sync between devices, signal history, IV rank/percentile history', 'Free account', '<b>Supabase</b> or <b>Neon</b> free Postgres')}
      ${row('Alerts while the app is closed (iPhone push)', 'Free account', 'Database + scheduled job (GitHub Actions) + Web Push keys')}
      ${row('Real-time quotes / 5-second refresh', 'Free account', '<b>Alpaca</b> (free real-time IEX feed)')}
      ${row('SEC EDGAR direct (full 13F/Form 4 history)', 'Your OK', 'Free, but SEC requires a contact name/email in each request')}
    </table></div></div>
    <div class="card"><h2>Needs paid market data</h2><div class="scan-wrap"><table class="tbl">
      ${row('True order flow: volume delta, CVD, bid/ask imbalance, icebergs', 'Paid data', 'Tick-level trades + quotes (e.g. Polygon/Massive, Databento)')}
      ${row('Real-time options flow: sweeps, block trades, dealer positioning', 'Paid data', 'Options-flow vendors (e.g. Unusual Whales, Polygon options)')}
      ${row('Real-time dark pool & block prints', 'Paid data', 'FINRA ATS data is free but weeks delayed')}
      ${row('Whole-market real-time analyst feed', 'Paid data', 'e.g. Benzinga; free data is per ticker')}
      ${row('ISM PMI', 'Paid data', 'Licensed by ISM')}
    </table></div></div>
    <p class="note">MarketPilot never places orders and never asks for brokerage passwords. Scores describe evidence, not probabilities.</p>`;
}

// ---------------------------------------------------------------- engine settings
export function renderEngine(el) {
  const w = { ...DEFAULT_WEIGHTS, ...(state.engine.weights || {}) }, t = { ...DEFAULT_THRESHOLDS, ...(state.engine.thresholds || {}) };
  const tot = Object.values(w).reduce((a, b) => a + b, 0);
  el.innerHTML = `
    <div class="section-head"><h2>Signal engine</h2></div>
    <div class="card"><h2>Refresh timer</h2>
      <label class="small muted">Auto-refresh while the app is open
        <select id="eng-refresh">${REFRESH_OPTIONS.map(([v, l]) => `<option value="${v}" ${state.settings.refreshSec === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <p class="note">Free Yahoo data updates roughly once a minute and may be delayed, so very fast refresh mostly re-reads the same numbers. 5-second refresh is only meaningful with a real-time feed (Alpaca).</p>
    </div>
    <div class="card"><h2>Score weights (total ${tot})</h2>
      <div class="form">${Object.entries(CATEGORIES).map(([k, c]) => `<label>${c.label}<input type="number" min="0" max="50" step="1" data-w="${k}" value="${w[k]}" /></label>`).join('')}</div>
      <p class="note">Quality = points earned in the winning direction ÷ total weight × 100. Missing categories earn 0, which lowers quality and coverage instead of being guessed.</p>
    </div>
    <div class="card"><h2>Signal thresholds</h2>
      <div class="form">
        <label>STRONG BUY/SELL at quality ≥<input type="number" min="0" max="100" data-t="strong" value="${t.strong}" /></label>
        <label>BUY/SELL at quality ≥<input type="number" min="0" max="100" data-t="normal" value="${t.normal}" /></label>
        <label>Minimum data coverage (0–1)<input type="number" min="0" max="1" step="0.05" data-t="minCoverage" value="${t.minCoverage}" /></label>
        <label>Minimum net direction (0–1)<input type="number" min="0" max="1" step="0.05" data-t="minNet" value="${t.minNet}" /></label>
        <label>Pro Scalper relative volume ≥<input type="number" min="0.5" max="5" step="0.1" id="eng-rvol" value="${state.engine.scalperRvol ?? SCALPER_DEFAULTS.rvol}" /></label>
        <label>Minimum reward:risk<input type="number" min="0.5" max="5" step="0.5" id="eng-rr" value="${state.risk.minRR}" /></label>
      </div>
      <button class="btn secondary sm" id="eng-reset">Reset to defaults</button>
      <p class="note">These are starting points, not validated values. Use More → Backtest lab (Pro Scalper strategy, in- vs out-of-sample) before trusting them.</p>
    </div>`;
  el.oninput = (e) => {
    const x = e.target;
    if (x.dataset.w) { state.engine.weights = { ...(state.engine.weights || {}), [x.dataset.w]: Math.max(0, +x.value || 0) }; }
    if (x.dataset.t) { state.engine.thresholds = { ...(state.engine.thresholds || {}), [x.dataset.t]: +x.value }; }
    if (x.id === 'eng-rvol') state.engine.scalperRvol = +x.value || SCALPER_DEFAULTS.rvol;
    if (x.id === 'eng-rr') state.risk.minRR = +x.value || 2;
    save();
  };
  $('#eng-refresh', el).onchange = (e) => { state.settings.refreshSec = +e.target.value; save(); nav.restartTimer?.(); toast(`Refresh: ${REFRESH_OPTIONS.find((o) => o[0] === +e.target.value)[1]}`); };
  $('#eng-reset', el).onclick = () => { state.engine = { weights: null, thresholds: null, scalperRvol: SCALPER_DEFAULTS.rvol }; state.risk.minRR = 2; save(); renderEngine(el); };
}

// ---------------------------------------------------------------- daily report
let report = null, building = false;

async function buildReport() {
  building = true;
  const sess = marketSession();
  const [q, market, movers] = await Promise.all([
    getQuotesFor([...INDICES.map((x) => x[0]), ...SECTORS.map((x) => x[0]), 'SPY', ...tickers()]).catch(() => ({})),
    getMarketCtx().catch(() => null),
    getScreeners('day_gainers,day_losers,most_actives', 10).catch(() => null),
  ]);
  const rows = [];
  await pool(tickers(), 4, async (sym) => {
    try {
      const d = await getChart(sym, '1d');
      const deep = deepAnalyze(d, '1d');
      const sc = proScalper(d, deep, { htfTrend: Math.sign(state.scan[sym]?.['1w']?.score || 0), cfg: { minRR: state.risk.minRR } });
      let research = null;
      try { research = await getResearch(sym); } catch { /* optional */ }
      const ev = evaluate({ d, deep, scalper: sc, research, market, risk: state.risk });
      const d5 = await getChart(sym, '5m').catch(() => null);
      const deep5 = d5 ? deepAnalyze(d5, '5m') : null;
      const sc5 = deep5?.ok ? proScalper(d5, deep5, { htfTrend: Math.sign(state.scan[sym]?.['1h']?.score || 0), cfg: { rvol: state.engine.scalperRvol, minRR: state.risk.minRR }, marketOpen: d5.marketOpen }) : null;
      const now = Date.now() / 1000, L = d.bars.length - 1;
      rows.push({
        sym, q: q[sym], ev, sc, sc5, deep, research,
        analyst: (research?.analyst.actions || []).filter((x) => now - x.t < 3 * 86400),
        earnings: (research?.earnings.next || []).find((t) => t > now && t - now < 14 * 86400),
        sweeps: deep.sweeps.filter((e) => e.i >= L - 2), abs: deep.abs.events.filter((e) => e.i >= L - 2),
      });
    } catch { /* skip ticker */ }
  });
  report = { ts: Date.now(), sess, q, market, movers, rows };
  building = false;
}

function reportMarkdown(r) {
  const L = [];
  const p = (x) => fmtPx(x), pc = (x) => fmtPct(x, 2);
  L.push(`# MarketPilot daily report — ${new Date(r.ts).toLocaleString()}`, '', `Session: ${r.sess.label}. Data: free, delayed (Yahoo). Research only — not financial advice.`, '');
  L.push('## Market', ...INDICES.map(([s, n]) => `- ${n}: ${p(r.q[s]?.price)} (${pc(r.q[s]?.changePct)})`));
  const mc = r.market?.macro;
  if (mc) L.push(`- Macro: 2-yr ${mc.DGS2?.value?.toFixed(2) ?? '—'}%, 10-yr ${mc.DGS10?.value?.toFixed(2) ?? '—'}%, curve ${mc.T10Y2Y?.value?.toFixed(2) ?? '—'}; CPI ${mc.CPIAUCSL?.value?.toFixed(1) ?? '—'}% y/y; core PCE ${mc.PCEPILFE?.value?.toFixed(1) ?? '—'}%; unemployment ${mc.UNRATE?.value?.toFixed(1) ?? '—'}%; Fed funds ${mc.FEDFUNDS?.value?.toFixed(2) ?? '—'}% (FRED, latest published)`);
  if (r.market) L.push(`- Mood composite: ${r.market.composite != null ? r.market.composite.toFixed(0) + '/100' : 'open the Market tab to calculate'}; SPY ${r.market.spyAbove50 ? 'above' : 'below'} 50-day; VIX ${r.market.vix?.toFixed(1) ?? '—'}`);
  const sec = SECTORS.map(([s, n]) => ({ n, c: r.q[s]?.changePct })).filter((x) => x.c != null).sort((a, b) => b.c - a.c);
  if (sec.length) L.push(`- Sectors today: leaders ${sec.slice(0, 3).map((x) => `${x.n} ${pc(x.c)}`).join(', ')}; laggards ${sec.slice(-3).map((x) => `${x.n} ${pc(x.c)}`).join(', ')}`);
  L.push('', '## Watchlist', ...r.rows.sort((a, b) => (b.q?.changePct ?? -99) - (a.q?.changePct ?? -99)).map((x) => `- ${x.sym} ${p(x.q?.price)} (${pc(x.q?.changePct)}) — daily verdict ${x.ev.signal} (quality ${x.ev.quality}/100, ${x.ev.direction === 'bull' ? 'bullish' : x.ev.direction === 'bear' ? 'bearish' : 'no'} lean)`));
  const bull = r.rows.filter((x) => x.ev.direction === 'bull').sort((a, b) => b.ev.quality - a.ev.quality).slice(0, 5);
  const bear = r.rows.filter((x) => x.ev.direction === 'bear').sort((a, b) => b.ev.quality - a.ev.quality).slice(0, 5);
  const plan = (x) => (x.sc?.risk ? ` · plan: entry ${p(x.sc.entry[0])}–${p(x.sc.entry[1])}, stop ${p(x.sc.stop)}, TP ${x.sc.tps.map(p).join('/')}, R:R 1:${x.sc.rr.toFixed(1)}${x.sc.hypothetical ? ' (hypothetical)' : ''}` : '');
  L.push('', '## Strongest bullish setups (daily)', ...(bull.length ? bull.map((x) => `- ${x.sym}: quality ${x.ev.quality} — ${x.ev.bullCase.slice(0, 2).map((e) => e.text).join('; ')}${plan(x)}`) : ['- None']));
  L.push('', '## Strongest bearish setups (daily)', ...(bear.length ? bear.map((x) => `- ${x.sym}: quality ${x.ev.quality} — ${x.ev.bearCase.slice(0, 2).map((e) => e.text).join('; ')}${plan(x)}`) : ['- None']));
  const scal = r.rows.filter((x) => x.sc5 && x.sc5.signal !== 'WAIT');
  L.push('', '## Pro Scalper (5m)', ...(scal.length ? scal.map((x) => `- ${x.sym} ${x.sc5.signal} · entry ${p(x.sc5.entry[0])}–${p(x.sc5.entry[1])}, stop ${p(x.sc5.stop)}, R:R 1:${x.sc5.rr.toFixed(1)}`) : ['- No active setups (all WAIT)']));
  const sw = r.rows.flatMap((x) => x.sweeps.map((e) => `${x.sym}: ${e.status} ${e.dir === 'bull' ? 'bullish' : 'bearish'} sweep of ${e.kind} ${p(e.level)}`));
  L.push('', '## Liquidity sweeps (daily, last 3 bars)', ...(sw.length ? sw.map((s) => `- ${s}`) : ['- None']));
  const ab = r.rows.flatMap((x) => x.abs.map((e) => `${x.sym}: ${e.dir === 'bull' ? 'bullish' : 'bearish'} absorption at ${p(e.price)} (estimated)`));
  L.push('', '## Absorption (daily, estimated)', ...(ab.length ? ab.map((s) => `- ${s}`) : ['- None']));
  const an = r.rows.flatMap((x) => x.analyst.map((a) => `${x.sym}: ${a.firm} ${a.action === 'up' ? 'upgrade' : a.action === 'down' ? 'downgrade' : a.action} → ${a.to}${a.pt ? `, target ${a.priorPt ? p(a.priorPt) + ' → ' : ''}${p(a.pt)}` : ''}`));
  L.push('', '## Analyst actions (last 3 days)', ...(an.length ? an.map((s) => `- ${s}`) : ['- None on your watchlist']));
  const er = r.rows.filter((x) => x.earnings).sort((a, b) => a.earnings - b.earnings);
  L.push('', '## Upcoming earnings (14 days)', ...(er.length ? er.map((x) => `- ${x.sym}: ${new Date(x.earnings * 1000).toLocaleDateString()}`) : ['- None on your watchlist']));
  if (r.movers) for (const [k, l] of Object.entries(r.movers.lists)) L.push('', `## ${l.title}`, ...l.quotes.slice(0, 5).map((m) => `- ${m.symbol} ${p(m.price)} (${pc(m.changePct)})`));
  const risks = [];
  if (r.market?.vix > 25) risks.push(`Elevated volatility (VIX ${r.market.vix.toFixed(1)})`);
  if (r.market?.spyAbove50 === false) risks.push('S&P 500 below its 50-day average');
  if (er.length) risks.push(`${er.length} watchlist earnings report(s) in the next two weeks (gap risk)`);
  L.push('', '## Key risks', ...(risks.length ? risks.map((s) => `- ${s}`) : ['- No major flags from available data']));
  L.push('', '## Not included (needs keys/accounts)', '- Economic release calendar (FRED key) · AI narrative (Anthropic key) · real-time options flow & order flow (paid data)');
  return L.join('\n');
}

export async function renderReport(el) {
  const draw = () => {
    if (state.sub !== 'report') return;
    el.innerHTML = `<div class="section-head"><h2>Daily market report</h2></div>
      <div class="toolbar"><button class="btn sm" id="rep-build" ${building ? 'disabled' : ''}>${building ? 'Building…' : report ? 'Rebuild' : 'Build report'}</button>
        ${report ? '<button class="btn secondary sm" id="rep-dl">Download .md</button><button class="btn secondary sm" id="rep-copy">Copy</button><button class="btn secondary sm" id="rep-print">Print / PDF</button>' : ''}
        <span class="small muted">${report ? `Built ${new Date(report.ts).toLocaleTimeString()}` : `Analyzes your ${tickers().length} watchlist tickers on the daily and 5-minute charts.`}</span></div>
      ${report ? `<div class="card report">${mdToHtml(reportMarkdown(report))}</div>` : `<div class="empty">${building ? 'Fetching data for every ticker…' : 'Not built yet.'}</div>`}`;
    $('#rep-build', el).onclick = async () => { building = true; draw(); await buildReport(); draw(); };
    if (report) {
      $('#rep-dl', el).onclick = () => download(`marketpilot-report-${new Date().toLocaleDateString('en-CA')}.md`, reportMarkdown(report), 'text/markdown');
      $('#rep-copy', el).onclick = async () => toast((await copyText(reportMarkdown(report))) ? 'Report copied' : 'Clipboard unavailable — use Download');
      $('#rep-print', el).onclick = () => window.print();
      el.querySelector('.report').onclick = (e) => { const b = e.target.closest('[data-go]'); if (b) nav.go('chart', { symbol: b.dataset.go }); };
    }
  };
  draw();
  if (!report && !building) { await buildReport(); draw(); }
}

function mdToHtml(md) {
  return md.split('\n').map((l) => {
    if (l.startsWith('# ')) return `<h2 class="rep-title">${esc(l.slice(2))}</h2>`;
    if (l.startsWith('## ')) return `<h3>${esc(l.slice(3))}</h3>`;
    if (l.startsWith('- ')) { const t = esc(l.slice(2)).replace(/^([A-Z0-9.^-]{1,10})(:| )/, (m, s, sep) => (tickers().includes(s) ? `<button class="link" data-go="${s}"><b>${s}</b></button>${sep}` : m)); return `<li>${t}</li>`; }
    return l ? `<p class="small">${esc(l)}</p>` : '';
  }).join('').replace(/(<li>.*?<\/li>)+/g, (m) => `<ul class="rep-list">${m}</ul>`);
}
