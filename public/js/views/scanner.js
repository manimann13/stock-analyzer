import { $, esc, state, save, nav, SCAN_TFS, TF_LABEL, tickers, currentList, scoreChip, dirCls, dirIcon, getChart, getScreeners, getQuotesFor, getMarketCtx, pool, fmtPx, fmtPct, fmtBig, clsOf } from '../core.js';
import { deepAnalyze, HIGHER_TF } from '../deep.js';
import { proScalper } from '../scalper.js';
import { evaluate, DEFAULT_WEIGHTS, DEFAULT_THRESHOLDS } from '../signal.js';
import { sigBadge } from './report.js';

let sortBy = null; // tf key or 'avg'
let filter = 'all';
let mode = 'list';
let renderTs = 0;

const avgOf = (s) => {
  const row = state.scan[s] || {};
  const sc = SCAN_TFS.map((t) => (row[t]?.label !== 'Not enough data' ? row[t]?.score : null)).filter((x) => x != null);
  return sc.length ? Math.round(sc.reduce((a, b) => a + b, 0) / sc.length) : null;
};

export function renderScan(el) {
  el.innerHTML = `
    <div class="section-head"><h2>Scanner</h2></div>
    <div class="seg" id="scan-mode" style="margin-bottom:10px">
      <button data-m="list" class="${mode === 'list' ? 'active' : ''}">My list · all timeframes</button>
      <button data-m="market" class="${mode === 'market' ? 'active' : ''}">Market-wide opportunities</button>
    </div>
    <div id="scan-body"></div>`;
  $('#scan-mode', el).onclick = (e) => { const b = e.target.closest('[data-m]'); if (b) { mode = b.dataset.m; renderScan(el); } };
  if (mode === 'list') renderListScan($('#scan-body', el)); else renderOpp($('#scan-body', el));
}

// ---------------------------------------------------------------- my list × timeframes
function renderListScan(el) {
  const syms = tickers();
  const last = Math.max(0, ...syms.flatMap((s) => SCAN_TFS.map((t) => state.scan[s]?.[t]?.ts || 0)));
  let rows = [...syms];
  if (filter === 'bull') rows = rows.filter((s) => (avgOf(s) ?? 0) >= 15);
  if (filter === 'bear') rows = rows.filter((s) => (avgOf(s) ?? 0) <= -15);
  if (filter === 'aligned') rows = rows.filter((s) => { const sc = SCAN_TFS.map((t) => state.scan[s]?.[t]?.score).filter((x) => x != null); return sc.length >= 4 && (sc.every((x) => x >= 15) || sc.every((x) => x <= -15)); });
  if (sortBy) rows.sort((a, b) => ((sortBy === 'avg' ? avgOf(b) : state.scan[b]?.[sortBy]?.score) ?? -999) - ((sortBy === 'avg' ? avgOf(a) : state.scan[a]?.[sortBy]?.score) ?? -999));
  const fresh = [];
  for (const s of syms) for (const t of SCAN_TFS) for (const e of state.scan[s]?.[t]?.recent || []) if (e.dir !== 'neutral') fresh.push({ s, t, e });
  fresh.sort((a, b) => b.e.t - a.e.t);

  el.innerHTML = `
    <div class="toolbar"><span class="note" style="margin:0;flex:1">${esc(currentList().name)} · ${syms.length} tickers × ${SCAN_TFS.length} timeframes · ${last ? `last scan ${new Date(last).toLocaleTimeString()}` : 'not scanned yet'}</span>
      <button class="btn sm" id="scan-btn" ${state.scanning ? 'disabled' : ''}>${state.scanning ? 'Scanning…' : 'Scan now'}</button></div>
    <div class="seg" id="scan-filter" style="margin-bottom:10px">
      ${[['all', 'All'], ['bull', 'Bullish'], ['bear', 'Bearish'], ['aligned', 'Aligned']].map(([k, v]) => `<button data-f="${k}" class="${filter === k ? 'active' : ''}">${v}</button>`).join('')}
    </div>
    <div class="scan-wrap"><table class="scan">
      <thead><tr><th>Ticker</th>${SCAN_TFS.map((t) => `<th data-sort="${t}" class="${sortBy === t ? 'sorted' : ''}">${TF_LABEL[t]}</th>`).join('')}<th data-sort="avg" class="${sortBy === 'avg' ? 'sorted' : ''}">Avg</th></tr></thead>
      <tbody>${rows.map((s) => {
        const row = state.scan[s] || {}, avg = avgOf(s);
        return `<tr><td><button data-sym="${esc(s)}" data-tf="${state.tf}" class="sym-btn">${esc(s)}</button></td>${SCAN_TFS.map((t) => `<td><button data-sym="${esc(s)}" data-tf="${t}">${state.errors[`${s}|${t}`] ? '<span class="chip" title="Data error">!</span>' : scoreChip(row[t])}</button></td>`).join('')}
          <td>${avg == null ? '<span class="chip">·</span>' : scoreChip({ score: avg, label: 'Average' })}</td></tr>`;
      }).join('') || '<tr><td colspan="7" class="empty">No tickers match this filter.</td></tr>'}</tbody>
    </table></div>
    <p class="note">Momentum score (−100…+100) per timeframe. Open a ticker for the full MarketPilot verdict.</p>
    <div class="card" style="margin-top:12px"><h2>Fresh patterns (latest closed bar)</h2>
      <ul class="sig">${fresh.slice(0, 50).map(({ s, t, e }) => `<li class="clickable" data-sym="${esc(s)}" data-tf="${t}"><span class="ic ${dirCls(e.dir)}">${dirIcon(e.dir)}</span><span><b>${esc(s)}</b> ${TF_LABEL[t]} · ${esc(e.name)}</span><span class="w">${new Date(e.t * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span></li>`).join('') || '<li class="muted">Nothing fresh — run a scan.</li>'}</ul>
    </div>`;
  $('#scan-btn', el).onclick = () => runScan(true);
  $('#scan-filter', el).onclick = (e) => { const b = e.target.closest('[data-f]'); if (b) { filter = b.dataset.f; renderListScan(el); } };
  el.onclick = (e) => {
    const h = e.target.closest('th[data-sort]');
    if (h) { sortBy = sortBy === h.dataset.sort ? null : h.dataset.sort; renderListScan(el); return; }
    const b = e.target.closest('[data-sym]');
    if (b) { state.tf = b.dataset.tf; save(); nav.go('chart', { symbol: b.dataset.sym }); }
  };
}

export async function runScan(force = false) {
  if (state.scanning) return;
  state.scanning = true;
  const draw = () => { if (state.view === 'scan' && mode === 'list') renderScan($('#main')); };
  draw();
  await pool(tickers().flatMap((s) => SCAN_TFS.map((t) => [s, t])), 4, async ([s, t]) => {
    await getChart(s, t, { force: force && t === '5m' });
    if (Date.now() - renderTs > 400) { renderTs = Date.now(); draw(); }
  });
  state.scanning = false;
  draw();
}

export function scanIsStale() {
  return mode === 'list' && tickers().some((s) => !state.scan[s]?.['1d'] || Date.now() - state.scan[s]['1d'].ts > 120e3);
}

// ---------------------------------------------------------------- market-wide opportunities
const SOURCES = { day_gainers: 'Gainers', day_losers: 'Losers', most_actives: 'Most active', small_cap_gainers: 'Small-cap gainers', undervalued_growth_stocks: 'Undervalued growth', growth_technology_stocks: 'Growth tech', most_shorted_stocks: 'Most shorted' };
export const opp = { tf: '1d', rows: [], running: false, done: 0, total: 0, ts: 0, cat: 'all', error: null };

function setupsFor(d, deep, sc, meta, spyChg) {
  const a = d.analysis, s = a.series, L = d.bars.length - 1, x = deep.ext, out = [];
  const recent = (arr, k) => arr.filter((e) => e.i >= L - k);
  if (recent(a.events, 3).some((e) => e.name === '20-bar breakout')) out.push('Breakout');
  if (recent(a.events, 3).some((e) => e.name === '20-bar breakdown')) out.push('Breakdown');
  if (s.rsi[L] < 30) out.push('Oversold');
  if (s.rsi[L] > 70) out.push('Overbought');
  const rev = (dir) => recent(deep.ms.events, 10).some((e) => e.dir === dir && e.name !== 'BOS') || recent(a.events, 2).some((e) => e.dir === dir && e.kind === 'candle' && deep.zones.some((z) => z.type === (dir === 'bull' ? 'demand' : 'supply') && d.bars[e.i].l <= z.top && d.bars[e.i].h >= z.bottom));
  if (rev('bull')) out.push('Bullish reversal');
  if (rev('bear')) out.push('Bearish reversal');
  if (Math.abs(a.score) >= 40 && (x.rvol[L] ?? 0) >= 1.5) out.push(a.score > 0 ? 'Momentum up' : 'Momentum down');
  if (recent(a.events, 1).some((e) => e.name === 'Gap up')) out.push('Gap up');
  if (recent(a.events, 1).some((e) => e.name === 'Gap down')) out.push('Gap down');
  if (s.sma50[L] && s.sma200[L]) {
    if (s.sma50[L] < s.sma200[L] && s.sma50[L] >= s.sma200[L] * 0.97 && s.sma50[L] > s.sma50[L - 5]) out.push('Golden cross candidate');
    if (s.sma50[L] > s.sma200[L] && s.sma50[L] <= s.sma200[L] * 1.03 && s.sma50[L] < s.sma50[L - 5]) out.push('Death cross candidate');
  }
  if (recent(deep.sweeps, 5).length) out.push('Liquidity sweep');
  if (recent(deep.abs.events, 5).length) out.push('Absorption (est.)');
  if (sc.signal !== 'WAIT') out.push(`Pro Scalper ${sc.signal}`);
  if ((x.rvol[L] ?? 0) >= 2) out.push('Unusual volume');
  if (meta.sources?.includes('most_shorted_stocks') && a.score > 15) out.push('Short squeeze candidate');
  if (meta.changePct != null && spyChg != null && meta.changePct - spyChg > 2 && d.bars[L].c > (s.sma50[L] ?? Infinity)) out.push('High relative strength');
  if (meta.sources?.includes('undervalued_growth_stocks') && deep.ms.state === 'bullish') out.push('Long-term candidate');
  return out;
}

export async function runOpportunities(tf = opp.tf) {
  if (opp.running) return;
  Object.assign(opp, { running: true, tf, rows: [], done: 0, error: null });
  const draw = () => { if (state.view === 'scan' && mode === 'market') renderOpp($('#scan-body')); };
  draw();
  try {
    const [j, market, spyQ] = await Promise.all([getScreeners(Object.keys(SOURCES).join(','), 25), getMarketCtx().catch(() => null), getQuotesFor(['SPY']).catch(() => ({}))]);
    const meta = new Map();
    for (const [id, l] of Object.entries(j.lists)) for (const q of l.quotes) {
      if (!q.price || q.price < 2 || !['EQUITY', 'ETF'].includes(q.type)) continue;
      const m = meta.get(q.symbol) || { ...q, sources: [] };
      m.sources.push(id); meta.set(q.symbol, m);
    }
    const wq = await getQuotesFor(tickers()).catch(() => ({}));
    for (const s of tickers()) if (!meta.has(s)) meta.set(s, { symbol: s, name: wq[s]?.name || s, price: wq[s]?.price, changePct: wq[s]?.changePct, volume: wq[s]?.volume, sources: ['watchlist'] });
    const syms = [...meta.keys()].slice(0, 80);
    opp.total = syms.length;
    await pool(syms, 5, async (sym) => {
      try {
        const d = await getChart(sym, tf);
        const deep = deepAnalyze(d, tf);
        if (!deep.ok) return;
        const m = meta.get(sym), L = d.bars.length - 1;
        const htf = HIGHER_TF[tf], hs = htf ? state.scan[sym]?.[htf] : null;
        const sc = proScalper(d, deep, { htfTrend: hs ? Math.sign(hs.score) * (Math.abs(hs.score) >= 15) : 0, htfLabel: htf ? TF_LABEL[htf] : '', cfg: { rvol: state.engine.scalperRvol, minRR: state.risk.minRR }, marketOpen: d.marketOpen });
        const avgVol = m.avgVolume ?? (d.bars.slice(-20).reduce((a, b) => a + b.v, 0) / 20) * (tf === '1d' ? 1 : 0);
        const dollarVol = avgVol ? avgVol * d.bars[L].c : null;
        const ev = evaluate({ d, deep, scalper: sc, market, liquidity: dollarVol != null ? { avgDollarVol: dollarVol } : undefined, weights: { ...DEFAULT_WEIGHTS, ...(state.engine.weights || {}) }, thresholds: { ...DEFAULT_THRESHOLDS, ...(state.engine.thresholds || {}) }, risk: state.risk });
        const liq = dollarVol == null ? 0.7 : dollarVol >= 2e7 ? 1 : dollarVol >= 5e6 ? 0.7 : 0.4;
        opp.rows.push({
          sym, name: m.name, price: d.bars[L].c, changePct: m.changePct, sources: m.sources, signal: ev.signal, quality: ev.quality, direction: ev.direction,
          coverage: ev.coverage, rvol: deep.ext.rvol[L], dollarVol, scalper: sc.signal, setups: setupsFor(d, deep, sc, m, spyQ.SPY?.changePct),
          rank: ev.quality * liq * (0.5 + ev.coverage / 2), vetoes: ev.vetoes,
        });
      } finally {
        opp.done++;
        if (Date.now() - renderTs > 500) { renderTs = Date.now(); draw(); }
      }
    });
  } catch (e) { opp.error = e.message; }
  opp.rows.sort((a, b) => b.rank - a.rank);
  opp.running = false; opp.ts = Date.now();
  draw();
}

function renderOpp(el) {
  if (!el) return;
  const cats = {};
  for (const r of opp.rows) for (const s of r.setups) cats[s] = (cats[s] || 0) + 1;
  const rows = opp.rows.filter((r) => opp.cat === 'all' || (opp.cat === 'signals' ? r.signal !== 'WAIT' : r.setups.includes(opp.cat)));
  el.innerHTML = `
    <div class="toolbar">
      <label class="small muted">Timeframe <select id="opp-tf">${['5m', '15m', '1h', '1d'].map((t) => `<option value="${t}" ${t === opp.tf ? 'selected' : ''}>${TF_LABEL[t]}</option>`).join('')}</select></label>
      <button class="btn sm" id="opp-run" ${opp.running ? 'disabled' : ''}>${opp.running ? `Scanning ${opp.done}/${opp.total}…` : opp.ts ? 'Rescan' : 'Scan the market'}</button>
      <span class="small muted">${opp.ts ? `Last scan ${new Date(opp.ts).toLocaleTimeString()} · ${opp.rows.length} candidates` : ''}</span>
    </div>
    ${opp.error ? `<p class="err small">${esc(opp.error)}</p>` : ''}
    ${opp.rows.length ? `<div class="chips" id="opp-cats">
      <button class="toggle ${opp.cat === 'all' ? 'on' : ''}" data-cat="all">All ${opp.rows.length}</button>
      <button class="toggle ${opp.cat === 'signals' ? 'on' : ''}" data-cat="signals">BUY/SELL signals ${opp.rows.filter((r) => r.signal !== 'WAIT').length}</button>
      ${Object.entries(cats).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<button class="toggle ${opp.cat === k ? 'on' : ''}" data-cat="${esc(k)}">${esc(k)} ${n}</button>`).join('')}
    </div>
    <div class="scan-wrap"><table class="tbl opp"><thead><tr><th>Ticker</th><th>Signal</th><th>Quality</th><th>Chg</th><th>RVOL</th><th>Setups</th></tr></thead><tbody>
      ${rows.slice(0, 60).map((r) => `<tr class="clickable" data-sym="${esc(r.sym)}"><td><b>${esc(r.sym)}</b><br><span class="small muted">${esc(r.name || '').slice(0, 22)}</span></td>
        <td>${sigBadge(r.signal, true)}${r.vetoes.length ? '<br><span class="small muted">risk veto</span>' : ''}</td>
        <td class="num">${r.quality}<br><span class="small muted">${Math.round(r.coverage * 100)}% data</span></td>
        <td class="num ${clsOf(r.changePct)}">${fmtPct(r.changePct, 1)}<br><span class="small muted">${fmtPx(r.price)}</span></td>
        <td class="num">${r.rvol != null ? r.rvol.toFixed(1) + '×' : '—'}<br><span class="small muted">${r.dollarVol ? '$' + fmtBig(r.dollarVol) + '/d' : ''}</span></td>
        <td class="setups">${r.setups.map((s) => `<span class="chip sm">${esc(s)}</span>`).join('') || '<span class="muted small">—</span>'}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">No matches for this filter.</td></tr>'}
    </tbody></table></div>` : `<div class="empty">${opp.running ? 'Analyzing candidates…' : 'Pulls today’s gainers, losers, most active, small caps, undervalued growth, growth tech and most-shorted lists plus your watchlist, then runs the full engine on each.'}</div>`}
    <p class="note">Ranking = setup quality × liquidity × data coverage. Market-wide rows have no options/news/fundamentals loaded (lower coverage) — open a ticker for the full report. Candidates come from Yahoo screeners, not every listed stock.</p>`;
  $('#opp-run', el).onclick = () => runOpportunities($('#opp-tf', el).value);
  $('#opp-tf', el).onchange = (e) => { opp.tf = e.target.value; };
  el.onclick = (e) => {
    const c = e.target.closest('[data-cat]');
    if (c) { opp.cat = c.dataset.cat; renderOpp(el); return; }
    const r = e.target.closest('[data-sym]');
    if (r) { state.tf = opp.tf; save(); nav.go('chart', { symbol: r.dataset.sym }); }
  };
}
