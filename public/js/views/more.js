import {
  $, esc, state, save, nav, TFS, TF_LABEL, PALETTE, SYM_RE, tickers, currentList, allSymbols, fmtPx, fmtPct, clsOf, dirCls, dirIcon,
  getChart, getProfile, getJSON, pool, toast, uid, searchBox, exportData, importData, download, flags, desktop,
} from '../core.js';
import { eventStats, mergeStats, finalize, STRATEGIES, runStrategy, alignDaily, returnsOf, correlation, beta, maxDrawdown } from '../backtest.js';
import { lineChart } from '../charts.js';
import { PERIODS_PER_YEAR } from '../ta-extra.js';
import { renderSources, renderEngine, renderReport } from './more-pages.js';

const US_EX = new Set(['NASDAQ', 'NYSE', 'NYSEArca', 'NYSE American', 'Cboe US', 'BATS', 'NasdaqGS', 'NasdaqGM', 'NasdaqCM']);
const STOP = new Set(['inc', 'incorporated', 'corp', 'corporation', 'co', 'company', 'ltd', 'plc', 'sa', 'ag', 'nv', 'the', 'class', 'a', 'b', 'c', 'cdr', 'holdings', 'group']);
const norm = (n) => String(n || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w && !STOP.has(w)).slice(0, 3).join(' ');

const PAGES = {
  report: { icon: '📰', title: 'Daily market report', desc: 'Market, watchlist verdicts, best setups, sweeps, analyst actions, earnings, risks.' },
  compare: { icon: '⇄', title: 'Compare', desc: 'Performance, volatility, drawdown, beta and correlation side by side.' },
  backtest: { icon: '⏱', title: 'Backtest lab', desc: 'How each pattern played out across your list, and strategy tests vs buy-and-hold.' },
  overlap: { icon: '◎', title: 'ETF overlap', desc: 'What’s inside your ETFs and how much they overlap.' },
  journal: { icon: '✎', title: 'Journal', desc: 'All your notes across tickers.' },
  engine: { icon: '⚖︎', title: 'Signal engine & refresh', desc: 'Score weights, BUY/SELL thresholds, Pro Scalper volume, refresh timer.' },
  sources: { icon: 'ⓘ', title: 'Data sources & limitations', desc: 'What’s live, what’s estimated, what needs a key or paid data.' },
  settings: { icon: '⚙︎', title: 'Settings & backup', desc: 'Lists, bulk add, verify tickers, extended hours, notifications, backup.' },
};

let charts = [];
export function destroyMore() { charts.forEach((c) => c?.remove()); charts = []; }

export function renderMore(el) {
  destroyMore();
  const sub = state.sub;
  if (!sub || !PAGES[sub]) {
    el.innerHTML = `<div class="section-head"><h2>More</h2></div>
      <div class="list">${Object.entries(PAGES).map(([k, p]) => `<button class="row menu-row" data-sub="${k}"><span class="menu-ic">${p.icon}</span><div style="min-width:0"><div class="sym">${p.title}</div><div class="name">${p.desc}</div></div><span class="muted">›</span></button>`).join('')}</div>`;
    el.onclick = (e) => { const b = e.target.closest('[data-sub]'); if (b) nav.go('more', { sub: b.dataset.sub }); };
    return;
  }
  el.onclick = null;
  ({ report: renderReport, compare: renderCompare, backtest: renderBacktest, overlap: renderOverlap, journal: renderJournal, engine: renderEngine, sources: renderSources, settings: renderSettings })[sub](el);
}

// ---------------------------------------------------------------- compare
const RANGES = { '1M': 21, '3M': 63, '6M': 126, '1Y': 252, '2Y': 504, '5Y': 1260, '10Y': 2520 };
const rangeParam = (r) => (r === '5Y' ? '5y' : r === '10Y' ? '10y' : null);

async function renderCompare(el) {
  const cfg = state.compare;
  el.innerHTML = `
    <div class="section-head"><h2>Compare</h2></div>
    <div id="cmp-search"></div>
    <div class="chips" id="cmp-chips">${cfg.symbols.map((s, i) => `<span class="chip-x" style="--c:${PALETTE[i % PALETTE.length]}"><b>${esc(s)}</b><button data-rm="${esc(s)}" aria-label="Remove ${esc(s)}">✕</button></span>`).join('')}
      <button class="btn secondary sm" id="cmp-list">Use ${esc(currentList().name)}</button></div>
    <div class="toolbar">
      <div class="seg" id="cmp-range">${Object.keys(RANGES).map((r) => `<button data-r="${r}" class="${cfg.range === r ? 'active' : ''}">${r}</button>`).join('')}</div>
      <label class="small muted">Benchmark <select id="cmp-bench">${[...new Set([cfg.bench, 'QQQM', 'SPY', 'QQQ', ...cfg.symbols])].map((s) => `<option ${s === cfg.bench ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></label>
    </div>
    <div class="chart-box"><div id="cmp-chart" class="cmp-chart"></div></div>
    <div class="card" id="cmp-stats"><div class="empty">Loading…</div></div>
    <div class="card" id="cmp-corr"></div>
    <p class="note">Daily closes. Vol. = annualized volatility; Max DD = largest peak-to-trough drop; Beta & Corr. are vs the benchmark using daily returns.</p>`;

  searchBox($('#cmp-search', el), {
    placeholder: 'Add to comparison', onPick: (s) => {
      if (!cfg.symbols.includes(s)) cfg.symbols.push(s);
      cfg.symbols = cfg.symbols.slice(-10); save(); renderCompare(el);
    },
  });
  $('#cmp-chips', el).onclick = (e) => {
    const b = e.target.closest('[data-rm]');
    if (b) { cfg.symbols = cfg.symbols.filter((s) => s !== b.dataset.rm); save(); renderCompare(el); }
    if (e.target.id === 'cmp-list') { cfg.symbols = tickers().slice(0, 10); save(); renderCompare(el); }
  };
  $('#cmp-range', el).onclick = (e) => { const b = e.target.closest('[data-r]'); if (b) { cfg.range = b.dataset.r; save(); renderCompare(el); } };
  $('#cmp-bench', el).onchange = (e) => { cfg.bench = e.target.value; save(); renderCompare(el); };

  const syms = [...new Set([...cfg.symbols, cfg.bench])];
  const data = {};
  const errs = [];
  await pool(syms, 4, async (s) => {
    try { data[s] = (await getChart(s, '1d', { range: rangeParam(cfg.range) })).bars; } catch (e) { errs.push(`${s}: ${e.message}`); }
  });
  if (state.sub !== 'compare' || !$('#cmp-chart')) return;
  const avail = Object.fromEntries(Object.entries(data).filter(([, b]) => b?.length > 5));
  if (Object.keys(avail).length < 1) { $('#cmp-stats').innerHTML = `<div class="empty">No data. ${esc(errs.join('; '))}</div>`; return; }
  // Align without newly-listed names so they don't truncate everyone else's history.
  const n = RANGES[cfg.range];
  const series = {};
  for (const [s, bars] of Object.entries(avail)) series[s] = bars.slice(-(n + 1));
  const day = (t) => Math.floor(t / 86400) * 86400;
  const lines = cfg.symbols.filter((s) => series[s]).map((s, i) => {
    const b = series[s], base = b[0].c;
    return { name: s, color: PALETTE[cfg.symbols.indexOf(s) % PALETTE.length], data: b.map((x) => ({ time: day(x.t), value: (x.c / base - 1) * 100 })) };
  });
  destroyMore();
  charts.push(lineChart($('#cmp-chart'), lines, { percentFmt: true }));

  const benchBars = series[cfg.bench];
  const rows = cfg.symbols.filter((s) => series[s]).map((s) => {
    const b = series[s], closes = b.map((x) => x.c), r = returnsOf(b);
    const mean = r.reduce((a, x) => a + x, 0) / (r.length || 1);
    const vol = Math.sqrt(r.reduce((a, x) => a + (x - mean) ** 2, 0) / Math.max(1, r.length - 1)) * Math.sqrt(252) * 100;
    let bt = null, cr = null;
    if (benchBars && s !== cfg.bench) {
      const al = alignDaily({ a: b, m: benchBars });
      bt = beta(returnsOf(al.bars.a), returnsOf(al.bars.m)); cr = correlation(returnsOf(al.bars.a), returnsOf(al.bars.m));
    }
    return { s, ret: (closes[closes.length - 1] / closes[0] - 1) * 100, vol, dd: maxDrawdown(closes), bt, cr, days: b.length - 1 };
  });
  $('#cmp-stats').innerHTML = `<h2>Stats · ${cfg.range}</h2><div class="scan-wrap"><table class="tbl">
    <thead><tr><th>Ticker</th><th>Return</th><th title="Annualized volatility">Vol.</th><th title="Max drawdown">Max DD</th><th title="Beta vs ${esc(cfg.bench)}">Beta</th><th title="Correlation vs ${esc(cfg.bench)}">Corr.</th></tr></thead>
    <tbody>${rows.map((r) => `<tr><td style="white-space:nowrap"><span class="dot" style="background:${PALETTE[cfg.symbols.indexOf(r.s) % PALETTE.length]}"></span><b>${esc(r.s)}</b>${r.days < n - 5 ? ' <span class="muted small" title="Shorter history">*</span>' : ''}</td>
      <td class="num ${clsOf(r.ret)}">${fmtPct(r.ret, 1)}</td><td class="num">${r.vol.toFixed(1)}%</td><td class="num down">−${r.dd.toFixed(1)}%</td>
      <td class="num">${r.bt?.toFixed(2) ?? '—'}</td><td class="num">${r.cr?.toFixed(2) ?? '—'}</td></tr>`).join('')}</tbody></table></div>
    ${rows.some((r) => r.days < n - 5) ? '<p class="note">* Shorter history than the selected range (recent listing).</p>' : ''}
    ${errs.length ? `<p class="note err">${esc(errs.join('; '))}</p>` : ''}`;

  const cs = cfg.symbols.filter((s) => series[s]);
  const rets = {};
  for (const a of cs) rets[a] = series[a];
  const cell = (v) => {
    if (v == null) return '<td class="num muted">—</td>';
    const a = Math.min(1, Math.abs(v));
    return `<td class="num" style="background:color-mix(in srgb, ${v >= 0 ? 'var(--up)' : 'var(--down)'} ${Math.round(a * 45)}%, transparent)">${v.toFixed(2)}</td>`;
  };
  $('#cmp-corr').innerHTML = cs.length > 1 ? `<h2>Correlation of daily returns</h2><div class="scan-wrap"><table class="tbl corr"><thead><tr><th></th>${cs.map((s) => `<th>${esc(s)}</th>`).join('')}</tr></thead><tbody>
    ${cs.map((a) => `<tr><th>${esc(a)}</th>${cs.map((b) => { if (a === b) return '<td class="num muted">1</td>'; const al = alignDaily({ a: rets[a], b: rets[b] }); return cell(correlation(returnsOf(al.bars.a), returnsOf(al.bars.b))); }).join('')}</tr>`).join('')}
    </tbody></table></div><p class="note">1 = move together, 0 = unrelated, −1 = opposite. High correlation means less diversification.</p>` : '';
}

// ---------------------------------------------------------------- backtest lab
const bt = { tf: '1d', hist: '2y', h: 10, strat: 'ema_cross', sym: null, stf: '1d', shist: '10y' };

function renderBacktest(el) {
  bt.sym ||= tickers()[0] || 'QQQM';
  el.innerHTML = `
    <div class="section-head"><h2>Backtest lab</h2></div>
    <div class="card"><h2>Pattern performance across ${esc(currentList().name)}</h2>
      <div class="form">
        <label>Timeframe<select id="bt-tf">${TFS.map((t) => `<option value="${t}" ${t === bt.tf ? 'selected' : ''}>${TF_LABEL[t]}</option>`).join('')}</select></label>
        <label>Look ahead<select id="bt-h">${[5, 10, 20].map((h) => `<option value="${h}" ${h === bt.h ? 'selected' : ''}>${h} bars</option>`).join('')}</select></label>
        <label class="full" id="bt-hist-wrap">Daily history<select id="bt-hist"><option value="2y">2 years</option><option value="10y" ${bt.hist === '10y' ? 'selected' : ''}>10 years</option></select></label>
        <div class="full"><button class="btn" id="bt-run">Run on ${tickers().length} tickers</button></div>
      </div>
      <div id="bt-out"></div>
    </div>
    <div class="card"><h2>Strategy tester</h2>
      <div class="form">
        <label>Ticker<input id="st-sym" list="st-syms" value="${esc(bt.sym)}" autocapitalize="characters" autocomplete="off" /><datalist id="st-syms">${allSymbols().map((s) => `<option value="${esc(s)}">`).join('')}</datalist></label>
        <label>Timeframe<select id="st-tf">${TFS.map((t) => `<option value="${t}" ${t === bt.stf ? 'selected' : ''}>${TF_LABEL[t]}</option>`).join('')}</select></label>
        <label class="full">Strategy<select id="st-strat">${Object.entries(STRATEGIES).map(([k, v]) => `<option value="${k}" ${k === bt.strat ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
        <label class="full" id="st-hist-wrap">Daily history<select id="st-hist"><option value="2y">2 years</option><option value="5y" ${bt.shist === '5y' ? 'selected' : ''}>5 years</option><option value="10y" ${bt.shist === '10y' ? 'selected' : ''}>10 years</option></select></label>
        <div class="full"><button class="btn" id="st-run">Run strategy</button></div>
      </div>
      <p class="small muted" id="st-desc">${esc(STRATEGIES[bt.strat].desc)}</p>
      <div id="st-out"></div>
    </div>
    <p class="note">Trades fill at the close of the signal bar; no fees, slippage or taxes. Long only. Past performance doesn’t predict future results.</p>`;

  const syncHist = () => {
    $('#bt-hist-wrap').style.display = $('#bt-tf').value === '1d' ? '' : 'none';
    $('#st-hist-wrap').style.display = $('#st-tf').value === '1d' ? '' : 'none';
  };
  syncHist();
  $('#bt-tf').onchange = syncHist; $('#st-tf').onchange = syncHist;
  $('#st-strat').onchange = (e) => { $('#st-desc').textContent = STRATEGIES[e.target.value].desc; };
  $('#bt-run').onclick = () => runPatternLab();
  $('#st-run').onclick = () => runStrategyTest();
}

async function runPatternLab() {
  bt.tf = $('#bt-tf').value; bt.h = +$('#bt-h').value; bt.hist = $('#bt-hist').value;
  const out = $('#bt-out'), btn = $('#bt-run');
  btn.disabled = true;
  const syms = tickers(), all = [];
  let done = 0, bars = 0;
  out.innerHTML = '<div class="empty">Loading history…</div>';
  await pool(syms, 4, async (s) => {
    const d = await getChart(s, bt.tf, { range: bt.tf === '1d' && bt.hist === '10y' ? '10y' : null });
    all.push(eventStats(d.bars, d.analysis.events, [bt.h]));
    bars += d.bars.length; done++;
    if ($('#bt-out')) out.innerHTML = `<div class="empty">Analyzed ${done}/${syms.length}…</div>`;
  });
  btn.disabled = false;
  if (!$('#bt-out')) return;
  const rows = mergeStats(all).map((s) => ({ ...s, f: finalize(s.h[bt.h]) })).filter((s) => s.f.n > 0).sort((a, b) => b.f.n - a.f.n);
  out.innerHTML = `<p class="small muted">${done} tickers · ${bars.toLocaleString()} bars · ${TF_LABEL[bt.tf]} · outcome ${bt.h} bars after the signal</p>
    <div class="scan-wrap"><table class="tbl sortable"><thead><tr><th>Pattern</th><th>Times</th><th>Worked</th><th>Avg move</th><th>Avg size</th></tr></thead><tbody>
    ${rows.map((s) => `<tr><td><span class="${dirCls(s.dir)}">${dirIcon(s.dir)}</span> ${esc(s.name)}</td><td class="num">${s.f.n}</td>
      <td class="num ${s.dir === 'neutral' ? 'muted' : s.f.win >= 55 ? 'up' : s.f.win <= 45 ? 'down' : ''}">${s.dir === 'neutral' ? '—' : s.f.win.toFixed(0) + '%'}</td>
      <td class="num ${clsOf(s.f.avg)}">${fmtPct(s.f.avg)}</td><td class="num">${s.f.absAvg.toFixed(2)}%</td></tr>`).join('')}
    </tbody></table></div>
    <p class="note">“Worked” = price ended up in the pattern’s direction ${bt.h} bars later. Compare it with ~50% (coin flip) and with how often the stock simply rose. Fewer than ~30 occurrences is a small sample.</p>`;
}

async function runStrategyTest() {
  const sym = $('#st-sym').value.trim().toUpperCase();
  if (!SYM_RE.test(sym)) return toast('Enter a valid ticker');
  bt.sym = sym; bt.stf = $('#st-tf').value; bt.strat = $('#st-strat').value; bt.shist = $('#st-hist').value;
  const out = $('#st-out');
  out.innerHTML = '<div class="empty">Running…</div>';
  let d;
  try { d = await getChart(sym, bt.stf, { range: bt.stf === '1d' && bt.shist !== '2y' ? bt.shist : null }); } catch (e) { out.innerHTML = `<div class="empty err">${esc(e.message)}</div>`; return; }
  const r = runStrategy(d.bars, bt.strat, { series: d.analysis.series, costBps: state.risk.costBps, ppy: PERIODS_PER_YEAR[bt.stf] || 252 });
  const n2 = (x, k = 2) => (x == null || !Number.isFinite(x) ? '—' : x.toFixed(k));
  const row = (lbl, m) => `<tr><td>${lbl}</td><td class="num">${m.count}</td><td class="num ${clsOf(m.totalRet)}">${fmtPct(m.totalRet, 1)}</td><td class="num">${m.winRate == null ? '—' : m.winRate.toFixed(0) + '%'}</td><td class="num">${n2(m.profitFactor)}</td><td class="num">${n2(m.sharpe)}</td><td class="num">−${m.maxDD.toFixed(1)}%</td></tr>`;
  const from = new Date(d.bars[0].t * 1000).toLocaleDateString(), to = new Date(d.bars[d.bars.length - 1].t * 1000).toLocaleDateString();
  destroyMore();
  out.innerHTML = `
    <p class="small muted">${esc(sym)} · ${TF_LABEL[bt.stf]} · ${from} → ${to} · ${d.bars.length.toLocaleString()} bars</p>
    <div class="stats-grid">
      <div class="stat"><span>Strategy</span><b class="num ${clsOf(r.totalRet)}">${fmtPct(r.totalRet, 1)}</b></div>
      <div class="stat"><span>Buy & hold</span><b class="num ${clsOf(r.bhRet)}">${fmtPct(r.bhRet, 1)}</b></div>
      <div class="stat"><span>Trades / win rate</span><b class="num">${r.count} / ${r.winRate == null ? '—' : r.winRate.toFixed(0) + '%'}</b></div>
      <div class="stat"><span>Max drawdown (vs B&H)</span><b class="num">−${r.maxDD.toFixed(1)}% <small>(−${r.bhDD.toFixed(1)}%)</small></b></div>
      <div class="stat"><span>Profit factor</span><b class="num">${n2(r.profitFactor)}</b></div>
      <div class="stat"><span>Expectancy / trade</span><b class="num ${clsOf(r.expectancy)}">${fmtPct(r.expectancy)}</b></div>
      <div class="stat"><span>Avg win / avg loss</span><b class="num"><span class="up">${fmtPct(r.avgWin, 1)}</span> / <span class="down">${fmtPct(r.avgLoss, 1)}</span></b></div>
      <div class="stat"><span>Sharpe / Sortino</span><b class="num">${n2(r.sharpe)} / ${n2(r.sortino)} <small>(B&H ${n2(r.bh_sharpe)})</small></b></div>
      <div class="stat"><span>Avg holding</span><b class="num">${r.avgHold != null ? r.avgHold.toFixed(1) + ' bars' : '—'}</b></div>
      <div class="stat"><span>Time in market</span><b class="num">${r.exposure.toFixed(0)}%</b></div>
    </div>
    <h3>In-sample vs out-of-sample <span class="small muted">(split at ${r.splitT ? new Date(r.splitT * 1000).toLocaleDateString() : '—'} · 70/30)</span></h3>
    <div class="scan-wrap"><table class="tbl"><thead><tr><th>Period</th><th>Trades</th><th>Return</th><th>Win</th><th>PF</th><th>Sharpe</th><th>Max DD</th></tr></thead><tbody>
      ${row('In-sample (first 70%)', r.inSample)}${row('Out-of-sample (last 30%)', r.outOfSample)}</tbody></table></div>
    <p class="note">Costs: ${r.costBps} bps per side (commission + slippage, set in Portfolio → Risk manager). Rules are fixed, not optimized, so the out-of-sample period is a genuine test — if it’s much worse than in-sample, treat the edge as unreliable. Long-only; survivorship bias applies when testing today’s winners.</p>
    <div class="chart-box"><div id="st-chart" class="cmp-chart"></div></div>
    <h3>Last trades</h3>
    <table class="tbl"><thead><tr><th>Entry</th><th>Exit</th><th>Return</th></tr></thead><tbody>
      ${r.trades.slice(-15).reverse().map((t) => `<tr><td class="small">${new Date(d.bars[t.entryI].t * 1000).toLocaleDateString()} @ ${fmtPx(t.entry)}</td><td class="small">${t.open ? '<i>open</i>' : `${new Date(d.bars[t.exitI].t * 1000).toLocaleDateString()} @ ${fmtPx(t.exit)}${t.reason && t.reason !== 'signal' ? ` (${t.reason})` : ''}`}</td><td class="num ${clsOf(t.ret)}">${fmtPct(t.ret)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">No trades triggered.</td></tr>'}
    </tbody></table>`;
  const off = d.gmtoffset || 0;
  charts.push(lineChart($('#st-chart'), [
    { name: 'Strategy', color: PALETTE[0], data: r.equity.map((x) => ({ time: x.t + off, value: x.v - 100 })) },
    { name: 'Buy & hold', color: '#8a94a3', dashed: true, data: r.bh.map((x) => ({ time: x.t + off, value: x.v - 100 })) },
  ], { percentFmt: true }));
}

// ---------------------------------------------------------------- ETF overlap
let overlapSyms = null;
async function renderOverlap(el) {
  overlapSyms ||= [...new Set(['QQQM', 'FAI', ...allSymbols().filter((s) => state.quotes[s]?.type === 'ETF')])].slice(0, 4);
  el.innerHTML = `
    <div class="section-head"><h2>ETF overlap</h2></div>
    <div id="ov-search"></div>
    <div class="chips">${overlapSyms.map((s, i) => `<span class="chip-x" style="--c:${PALETTE[i]}"><b>${esc(s)}</b><button data-rm="${esc(s)}" aria-label="Remove">✕</button></span>`).join('')}</div>
    <div id="ov-out"><div class="empty">Loading holdings…</div></div>`;
  searchBox($('#ov-search', el), { placeholder: 'Add an ETF (e.g. SMH, QQQ, SPY)', onPick: (s) => { if (!overlapSyms.includes(s)) overlapSyms.push(s); overlapSyms = overlapSyms.slice(-5); renderOverlap(el); } });
  el.querySelector('.chips').onclick = (e) => { const b = e.target.closest('[data-rm]'); if (b) { overlapSyms = overlapSyms.filter((s) => s !== b.dataset.rm); renderOverlap(el); } };

  const prof = {}, errs = [];
  await pool(overlapSyms, 3, async (s) => { try { const p = await getProfile(s); if (p.fund?.holdings?.length) prof[s] = p; else errs.push(`${s} isn’t a fund with holdings data`); } catch (e) { errs.push(`${s}: ${e.message}`); } });
  if (state.sub !== 'overlap' || !$('#ov-out')) return;
  const funds = overlapSyms.filter((s) => prof[s]);
  if (!funds.length) { $('#ov-out').innerHTML = `<div class="empty">${esc(errs.join('; ') || 'Add an ETF')}</div>`; return; }
  const w = (f, sym) => prof[f].fund.holdings.find((h) => h.symbol === sym)?.weight || 0;
  const union = [...new Set(funds.flatMap((f) => prof[f].fund.holdings.map((h) => h.symbol)))]
    .map((sym) => ({ sym, name: funds.map((f) => prof[f].fund.holdings.find((h) => h.symbol === sym)?.name).find(Boolean), ws: funds.map((f) => w(f, sym)) }))
    .sort((a, b) => b.ws.reduce((x, y) => x + y, 0) - a.ws.reduce((x, y) => x + y, 0));
  const pairs = [];
  for (let i = 0; i < funds.length; i++) for (let j = i + 1; j < funds.length; j++) {
    const a = funds[i], b = funds[j];
    const common = union.filter((u) => w(a, u.sym) && w(b, u.sym));
    pairs.push({ a, b, overlap: common.reduce((s, u) => s + Math.min(w(a, u.sym), w(b, u.sym)), 0) * 100, common: common.length });
  }
  const watched = new Set(allSymbols());
  $('#ov-out').innerHTML = `
    <div class="stats-grid">${funds.map((f) => `<div class="stat"><span>${esc(f)} · ${esc(prof[f].fund.category || 'ETF')}</span><b class="num">${prof[f].stats.expenseRatio != null ? (prof[f].stats.expenseRatio * 100).toFixed(2) + '% fee' : '—'}</b><small class="muted">top 10 = ${(prof[f].fund.holdings.reduce((s, h) => s + h.weight, 0) * 100).toFixed(0)}% of fund</small></div>`).join('')}</div>
    ${pairs.length ? `<div class="card"><h2>Overlap (top-10 holdings)</h2>${pairs.map((p) => `<div class="item"><div class="grow"><b>${esc(p.a)}</b> ↔ <b>${esc(p.b)}</b> <span class="muted small">${p.common} shared names</span></div><b class="num">${p.overlap.toFixed(1)}%</b></div>`).join('')}<p class="note">Overlap = sum of the smaller weight for each shared holding. Only the top 10 holdings are available for free, so true overlap is usually a bit higher.</p></div>` : ''}
    <div class="card"><h2>Holdings side by side</h2><div class="scan-wrap"><table class="tbl"><thead><tr><th>Holding</th>${funds.map((f) => `<th>${esc(f)}</th>`).join('')}</tr></thead><tbody>
      ${union.map((u) => `<tr class="${watched.has(u.sym) ? 'hl' : ''}"><td><button class="link" data-chart="${esc(u.sym)}"><b>${esc(u.sym)}</b></button> <span class="small muted">${esc(u.name || '')}</span></td>${u.ws.map((x) => `<td class="num ${x ? '' : 'muted'}">${x ? (x * 100).toFixed(2) + '%' : '—'}</td>`).join('')}</tr>`).join('')}
    </tbody></table></div><p class="note">Highlighted rows are tickers on your lists or in your portfolio.</p></div>
    ${errs.length ? `<p class="note err">${esc(errs.join('; '))}</p>` : ''}`;
  $('#ov-out').onclick = (e) => { const b = e.target.closest('[data-chart]'); if (b) nav.go('chart', { symbol: b.dataset.chart }); };
}

// ---------------------------------------------------------------- journal
let journalFilter = '';
function renderJournal(el) {
  const all = Object.entries(state.notes).flatMap(([sym, ns]) => ns.map((n) => ({ ...n, sym }))).sort((a, b) => b.ts - a.ts);
  const syms = [...new Set(all.map((n) => n.sym))].sort();
  const shown = journalFilter ? all.filter((n) => n.sym === journalFilter) : all;
  el.innerHTML = `
    <div class="section-head"><h2>Journal</h2><select id="j-filter"><option value="">All tickers</option>${syms.map((s) => `<option ${s === journalFilter ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></div>
    <div class="card">${shown.map((n) => `<div class="item note-item"><div class="grow"><div><button class="link" data-chart="${esc(n.sym)}"><b>${esc(n.sym)}</b></button> <span class="small muted">${new Date(n.ts).toLocaleString()}${n.price ? ` · ${fmtPx(n.price)}` : ''}${state.quotes[n.sym]?.price && n.price ? ` → now ${fmtPx(state.quotes[n.sym].price)} <span class="${clsOf(state.quotes[n.sym].price - n.price)}">${fmtPct((state.quotes[n.sym].price / n.price - 1) * 100)}</span>` : ''}</span></div><div class="pre">${esc(n.text)}</div></div><button class="btn danger" data-del="${esc(n.sym)}|${n.id}" aria-label="Delete">✕</button></div>`).join('') || '<div class="empty">No notes yet. Open any chart and use “Notes & journal”.</div>'}</div>`;
  $('#j-filter', el).onchange = (e) => { journalFilter = e.target.value; renderJournal(el); };
  el.onclick = (e) => {
    const c = e.target.closest('[data-chart]');
    if (c) return nav.go('chart', { symbol: c.dataset.chart });
    const d = e.target.closest('[data-del]');
    if (d && confirm('Delete this note?')) {
      const [sym, id] = d.dataset.del.split('|');
      state.notes[sym] = state.notes[sym].filter((n) => n.id !== id);
      if (!state.notes[sym].length) delete state.notes[sym];
      save(); renderJournal(el);
    }
  };
}

// ---------------------------------------------------------------- settings
function renderSettings(el) {
  const perm = 'Notification' in window ? Notification.permission : 'unsupported';
  el.innerHTML = `
    <div class="section-head"><h2>Settings & backup</h2></div>
    <div class="card"><h2>Watchlists</h2>
      ${state.lists.map((l) => `<div class="item"><input class="grow" data-rename="${esc(l.id)}" value="${esc(l.name)}" maxlength="40" aria-label="List name" /><span class="small muted">${l.tickers.length} tickers</span>
        <button class="btn secondary sm" data-open="${esc(l.id)}">Open</button><button class="btn danger" data-del-list="${esc(l.id)}" aria-label="Delete list" ${state.lists.length === 1 ? 'disabled' : ''}>✕</button></div>`).join('')}
      <button class="btn secondary" id="new-list" style="margin-top:8px">＋ New list</button>
    </div>
    <div class="card"><h2>Verify tickers</h2>
      <p class="small muted" style="margin-top:0">Checks every ticker on your lists: does it exist, what company/exchange it is, and whether the name also trades under other symbols (ambiguous).</p>
      <button class="btn secondary sm" id="verify-btn">Verify all tickers</button>
      <div id="verify-out"></div>
    </div>
    <div class="card"><h2>Add many tickers at once</h2>
      <p class="small muted" style="margin-top:0">Paste tickers separated by commas, spaces or new lines. They’re checked and added to <b>${esc(currentList().name)}</b>.</p>
      <textarea id="bulk" rows="3" placeholder="AMZN, AAPL, TSM, AMD, SMH, 000660.KS" autocapitalize="characters"></textarea>
      <button class="btn" id="bulk-add" style="margin-top:6px">Add tickers</button>
      <div id="bulk-out" class="small"></div>
    </div>
    <div class="card"><h2>Data</h2>
      <label class="check big"><input type="checkbox" id="ext" ${state.settings.extended ? 'checked' : ''} /> Include pre-market & after-hours bars on intraday charts</label>
      <p class="small muted">Extended-hours candles are drawn faded. Indicators then include those bars too. Watchlist always shows the extended price when it’s trading.</p>
    </div>
    <div class="card"><h2>Notifications</h2>
      <p class="small" style="margin-top:0">Status: <b>${perm}</b>. ${perm === 'denied' ? 'Re-enable in your browser / iPhone Settings → Notifications.' : ''}</p>
      ${perm === 'default' ? '<button class="btn" id="perm">Enable notifications</button>' : ''}
    </div>
    <div class="card"><h2>Backup & move to another device</h2>
      <p class="small muted" style="margin-top:0">Your lists, portfolio, alerts, notes and price lines live on this device. Export them to keep a backup or move them between your phone and computer.</p>
      <div class="actions">
        <button class="btn" id="exp-file">Download backup</button>
        <button class="btn secondary" id="exp-copy">Copy to clipboard</button>
        <label class="btn secondary file-btn">Restore from file<input type="file" id="imp-file" accept="application/json,.json" hidden /></label>
      </div>
      <details style="margin-top:10px"><summary class="small">Restore by pasting</summary>
        <textarea id="imp-text" rows="4" placeholder="Paste backup JSON here"></textarea><button class="btn secondary" id="imp-paste" style="margin-top:6px">Restore</button></details>
    </div>
    <div class="card"><h2>Install on iPhone</h2>
      <p class="small" style="margin:0">Open the site in <b>Safari</b> → <b>Share</b> → <b>Add to Home Screen</b>. It opens full-screen like an app and can show alert notifications (iOS 16.4+).</p>
    </div>
    <div class="card"><h2>About the data</h2>
      <p class="small" style="margin:0">Prices, news, profiles and ETF holdings come from Yahoo Finance’s free endpoints through this app’s own server functions — no API key needed. Unofficial and possibly delayed; every chart shows its source and time. Signals are rules-based technical analysis, not financial advice.</p>
    </div>
    <div class="card danger-zone"><h2>Reset</h2><button class="btn danger-solid" id="reset-all">Erase all data on this device</button></div>`;

  el.oninput = (e) => {
    const r = e.target.closest('[data-rename]');
    if (r) { const l = state.lists.find((x) => x.id === r.dataset.rename); l.name = r.value.trim().slice(0, 40) || 'Untitled'; save(); if (desktop.matches) nav.renderSide(); }
  };
  el.onclick = async (e) => {
    const t = e.target;
    const open = t.closest('[data-open]'), del = t.closest('[data-del-list]');
    if (open) { state.listId = open.dataset.open; save(); nav.go('watch'); return; }
    if (del) {
      const l = state.lists.find((x) => x.id === del.dataset.delList);
      if (!confirm(`Delete the list “${l.name}”? (Tickers in other lists and your portfolio are kept.)`)) return;
      state.lists = state.lists.filter((x) => x !== l);
      if (state.listId === l.id) state.listId = state.lists[0].id;
      save(); renderSettings(el); return;
    }
    if (t.id === 'new-list') { const id = uid(); state.lists.push({ id, name: `List ${state.lists.length + 1}`, tickers: [] }); state.listId = id; save(); renderSettings(el); return; }
    if (t.id === 'bulk-add') return bulkAdd();
    if (t.id === 'perm') { await Notification.requestPermission(); renderSettings(el); return; }
    if (t.id === 'exp-file') return download(`stock-analyzer-backup-${new Date().toISOString().slice(0, 10)}.json`, exportData());
    if (t.id === 'exp-copy') { try { await navigator.clipboard.writeText(exportData()); toast('Backup copied — paste it on your other device'); } catch { toast('Clipboard not available — use Download instead'); } return; }
    if (t.id === 'imp-paste') return restore($('#imp-text').value);
    if (t.id === 'reset-all') {
      if (!confirm('Erase all lists, portfolio, alerts, notes and settings on this device? This cannot be undone. (Tip: download a backup first.)')) return;
      flags.noSave = true;
      try { Object.keys(localStorage).filter((k) => k.startsWith('sa:')).forEach((k) => localStorage.removeItem(k)); } catch { /* ignore */ }
      location.reload();
    }
  };
  $('#verify-btn', el).onclick = async () => {
    const out = $('#verify-out', el), btn = $('#verify-btn', el);
    btn.disabled = true; out.innerHTML = '<p class="small muted">Checking…</p>';
    const syms = [...new Set(state.lists.flatMap((l) => l.tickers))];
    const q = {};
    for (let i = 0; i < syms.length; i += 40) {
      try { const j = await getJSON(`/api/quotes?symbols=${syms.slice(i, i + 40).map(encodeURIComponent).join(',')}`); for (const x of j.quotes) q[x.symbol] = x; } catch { /* shown as unknown */ }
    }
    const rows = [];
    await pool(syms, 4, async (sym) => {
      const x = q[sym];
      let others = [];
      if (x && !x.error) {
        try {
          const res = await getJSON(`/api/search?q=${encodeURIComponent((x.name || sym).split(/[ ,.]/)[0])}&quotes=10`);
          const key = norm(x.name);
          others = res.quotes.filter((r) => r.symbol !== sym && key && norm(r.name) === key && !/=F$|-USD$/.test(r.symbol));
        } catch { /* ignore */ }
      }
      rows.push({ sym, x, others });
    });
    rows.sort((a, b) => a.sym.localeCompare(b.sym));
    btn.disabled = false;
    out.innerHTML = `<div class="scan-wrap"><table class="tbl"><thead><tr><th>Ticker</th><th>Company · exchange</th><th>Status</th></tr></thead><tbody>${rows.map(({ sym, x, others }) => {
      const bad = !x || x.error || x.price == null;
      return `<tr><td><b>${esc(sym)}</b></td><td class="small">${bad ? '—' : `${esc(x.name)} · ${esc(x.exchange || '')} · ${esc(x.type || '')}`}</td>
        <td class="small">${bad ? `<span class="down">Invalid or delisted${x?.error ? `: ${esc(x.error)}` : ''}</span>` : (() => {
          const us = others.filter((o) => US_EX.has(o.exchange)), intl = others.filter((o) => !US_EX.has(o.exchange));
          return `<span class="up">✓ Verified</span>${us.length ? `<br><span class="chip sm bear">Ambiguous</span> also US-listed as ${us.map((o) => esc(o.symbol)).join(', ')}` : ''}${intl.length ? `<br><span class="muted">Also trades abroad: ${intl.slice(0, 3).map((o) => `${esc(o.symbol)} (${esc(o.exchange)})`).join(', ')}</span>` : ''}`;
        })()}</td></tr>`;
    }).join('')}</tbody></table></div><p class="note">“Ambiguous” = the same company has another US ticker (e.g. a second share class). Make sure you analyze the listing you actually trade. Renamed/merged tickers show as invalid here.</p>`;
  };
  $('#ext', el).onchange = (e) => { state.settings.extended = e.target.checked; save(); toast(e.target.checked ? 'Extended hours on' : 'Extended hours off'); };
  $('#imp-file', el).onchange = async (e) => { const f = e.target.files?.[0]; if (f) restore(await f.text()); };

  function restore(text) {
    try {
      importData(text);
      toast('Backup restored');
      nav.render(); nav.refresh();
    } catch (err) { toast(`Restore failed: ${err.message}`); }
  }

  async function bulkAdd() {
    const raw = $('#bulk').value.toUpperCase().split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);
    const syms = [...new Set(raw)].filter((s) => SYM_RE.test(s));
    if (!syms.length) return toast('Paste at least one ticker');
    const out = $('#bulk-out');
    out.textContent = `Checking ${syms.length}…`;
    const ok = [], bad = [];
    for (let i = 0; i < syms.length; i += 40) {
      const chunk = syms.slice(i, i + 40);
      try {
        const j = await getJSON(`/api/quotes?symbols=${chunk.map(encodeURIComponent).join(',')}`);
        for (const q of j.quotes) { if (q.error || q.price == null) bad.push(q.symbol); else { ok.push(q.symbol); state.quotes[q.symbol] = q; } }
      } catch { bad.push(...chunk); }
    }
    const list = currentList();
    const added = ok.filter((s) => !list.tickers.includes(s));
    list.tickers.push(...added);
    save();
    out.innerHTML = `${added.length ? `<span class="up">Added ${added.length}: ${esc(added.join(', '))}</span>` : 'Nothing new to add.'}${bad.length ? `<br><span class="down">Not found: ${esc(bad.join(', '))}</span>` : ''}`;
    $('#bulk').value = bad.join(', ');
    if (desktop.matches) nav.renderSide();
  }
}
