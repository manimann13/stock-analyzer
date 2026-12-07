import {
  $, esc, state, save, nav, TFS, TF_LABEL, VISIBLE_BARS, RANGE_LABEL, tfSeg, scoreChip, fmtPx, fmtPct, fmtSigned, fmtTime, fmtBig, fmtDate,
  ago, dirOf, clsOf, dirCls, dirIcon, getChart, peekChart, getProfile, getNews, getResearch, getOptions, getMarketCtx, pool, toast, uid,
  allSymbols, addToList, currentList, desktop, isIntraday, safeUrl,
} from '../core.js';
import { describe, PATTERN_INFO } from '../indicators.js';
import { eventStats, finalize } from '../backtest.js';
import { LWC, themeColors, baseOpts, alpha } from '../charts.js';
import { deepAnalyze, HIGHER_TF } from '../deep.js';
import { periodLevels } from '../structure.js';
import { histVol } from '../ta-extra.js';
import { proScalper } from '../scalper.js';
import { evaluate, horizons, DEFAULT_WEIGHTS, DEFAULT_THRESHOLDS } from '../signal.js';
import { optionsAnalytics } from '../options-math.js';
import { classifyHeadline, newsSummary } from '../news-sentiment.js';
import { Overlay } from '../overlay.js';
import { renderVerdict, renderScalper, renderOptionsCard, renderResearchCard, sigBadge } from './report.js';
import { info } from '../help.js';

// Simple mode: only the overlays a beginner needs.
const SIMPLE_OVERLAYS = { ema: true, vwap: true, sr: true, lines: true, zones: true };
const overlays = () => (state.settings.simple ? SIMPLE_OVERLAYS : state.overlays);

let C = null;
let btHorizon = 10;

const OVERLAY_KEYS = { ema: ['ema9', 'ema21'], sma: ['sma50', 'sma200'], bb: ['bbU', 'bbM', 'bbL'], vwap: ['vwap'] };
const EXTRA_KEYS = { emax: ['ema20', 'ema50', 'ema100', 'ema200'], kc: ['kcU', 'kcM', 'kcL'] };
const OVERLAY_GROUPS = [
  ['Moving averages & bands', { ema: 'EMA 9/21', emax: 'EMA 20/50/100/200', sma: 'SMA 50/200', bb: 'Bollinger', kc: 'Keltner', vwap: 'VWAP', avwap: 'Anchored VWAP' }],
  ['Levels', { sr: 'Support/Resist.', levels: 'Session & weekly levels', vp: 'Volume profile (POC/VA)', fib: 'Fibonacci', forms: 'Trendlines', lines: 'My lines' }],
  ['Smart-money concepts', { zones: 'Supply/Demand', ob: 'Order blocks', fvg: 'Fair value gaps', sweeps: 'Liquidity sweeps', absorb: 'Absorption (est.)', struct: 'BOS / CHoCH' }],
  ['Markers', { markers: 'Candles & patterns' }],
];
const PANES = { rsi: 'RSI 14', macd: 'MACD 12/26/9', stoch: 'Stochastic 14/3', srsi: 'Stoch RSI', adx: 'ADX 14 (+DI/−DI)', obv: 'On-balance volume', mfi: 'Money Flow Index', roc: 'Rate of change 12', ad: 'Accumulation/Distribution', rvol: 'Relative volume' };
const SHORT = {
  'Doji': 'Doji', 'Hammer': 'Ham', 'Shooting star': 'SStar', 'Bullish engulfing': 'Engulf', 'Bearish engulfing': 'Engulf', 'Morning star': 'MStar', 'Evening star': 'EStar',
  'Three white soldiers': '3WS', 'Three black crows': '3BC', 'EMA 9/21 bull cross': 'EMA×', 'EMA 9/21 bear cross': 'EMA×', 'Golden cross (50/200)': 'Golden', 'Death cross (50/200)': 'Death',
  'MACD bull cross': 'MACD', 'MACD bear cross': 'MACD', '20-bar breakout': 'BO', '20-bar breakdown': 'BD', 'Gap up': 'Gap', 'Gap down': 'Gap',
  'Bullish RSI divergence': 'RSI div', 'Bearish RSI divergence': 'RSI div', 'Bullish MACD divergence': 'MACD div', 'Bearish MACD divergence': 'MACD div',
  'Double top': 'DTop', 'Double bottom': 'DBot', 'Head & shoulders': 'H&S', 'Inverse head & shoulders': 'iH&S',
};

export function destroyChart() {
  if (!C) return;
  C.overlay?.destroy();
  C.main.remove(); C.paneA.remove(); C.paneB.remove();
  C = null;
}

function build(sym, tf) {
  destroyChart();
  const L = LWC();
  if (!L) { $('#c-main').innerHTML = '<div class="empty">Chart library failed to load — check your connection.</div>'; return; }
  const col = themeColors();
  const main = L.createChart($('#c-main'), baseOpts(col));
  const candles = main.addCandlestickSeries({ upColor: col.up, downColor: col.down, borderVisible: false, wickUpColor: col.up, wickDownColor: col.down });
  const vol = main.addHistogramSeries({ priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
  main.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
  const line = (color, lineWidth = 1.5, lineStyle = 0) => main.addLineSeries({ color, lineWidth, lineStyle, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
  const ov = {
    ema9: line('#f59e0b'), ema21: line('#8b5cf6'), sma50: line('#06b6d4'), sma200: line('#ec4899', 2),
    bbU: line(col.text, 1, 2), bbM: line(col.text, 1, 3), bbL: line(col.text, 1, 2), vwap: line('#eab308', 1.5, 2),
    ema20: line('#fb923c', 1), ema50: line('#38bdf8', 1), ema100: line('#a3e635', 1), ema200: line('#f472b6', 1.5),
    kcU: line('#14b8a6', 1, 2), kcM: line('#14b8a6', 1, 3), kcL: line('#14b8a6', 1, 2),
    avLow: line(col.up, 1.5, 1), avHigh: line(col.down, 1.5, 1),
  };
  const sub = baseOpts(col, { showTime: false, logo: false });
  const paneA = L.createChart($('#c-paneA'), sub), paneB = L.createChart($('#c-paneB'), sub);
  const charts = [main, paneA, paneB];
  let syncing = false;
  charts.forEach((c) => c.timeScale().subscribeVisibleLogicalRangeChange((r) => {
    if (syncing || !r) return;
    syncing = true; charts.forEach((o) => o !== c && o.timeScale().setVisibleLogicalRange(r)); syncing = false;
  }));
  main.subscribeCrosshairMove((p) => {
    const lg = $('#legend');
    if (!lg) return;
    const d = p.seriesData?.get(candles);
    lg.textContent = d ? `O ${fmtPx(d.open)}  H ${fmtPx(d.high)}  L ${fmtPx(d.low)}  C ${fmtPx(d.close)}` : '';
  });
  main.subscribeClick((p) => {
    if (!C?.addMode || !p.point) return;
    const price = candles.coordinateToPrice(p.point.y);
    if (price == null) return;
    C.addMode = false;
    $('#add-line-mode')?.classList.remove('on');
    addLine(C.sym, +price.toFixed(price < 1 ? 4 : 2), '', false);
  });
  const overlay = new Overlay($('#c-main'), main, candles);
  C = { main, candles, vol, ov, paneA, paneB, paneSeries: [[], []], priceLines: [], formSeries: [], overlay, sym, tf, fitted: false, col, addMode: false, ctx: {}, d: null };
}

// ---------------------------------------------------------------- lower panes
function fillPane(idx, d) {
  const chart = idx ? C.paneB : C.paneA, key = state.settings.panes[idx], col = C.col;
  C.paneSeries[idx].forEach((s) => chart.removeSeries(s));
  C.paneSeries[idx] = [];
  const lbl = $(`#pane-label-${idx}`);
  if (lbl) lbl.textContent = PANES[key] || '';
  const a = d.analysis.series, x = d.deep?.ext || {}, bars = d.bars, T = (t) => t + (d.gmtoffset || 0);
  const ser = (arr) => bars.map((b, i) => (arr && arr[i] != null ? { time: T(b.t), value: arr[i] } : { time: T(b.t) }));
  const add = (arr, color, opts = {}) => { const s = chart.addLineSeries({ color, lineWidth: 1.5, priceLineVisible: false, lastValueVisible: !!opts.last, ...opts }); s.setData(ser(arr)); C.paneSeries[idx].push(s); return s; };
  const hist = (arr, colorFn) => { const s = chart.addHistogramSeries({ priceLineVisible: false, lastValueVisible: false }); s.setData(bars.map((b, i) => (arr?.[i] == null ? { time: T(b.t) } : { time: T(b.t), value: arr[i], color: colorFn(arr[i], i) }))); C.paneSeries[idx].push(s); return s; };
  const guides = (s, levels) => levels.forEach(([p, c]) => s.createPriceLine({ price: p, color: c, lineStyle: 2, lineWidth: 1, axisLabelVisible: false }));
  switch (key) {
    case 'rsi': guides(add(a.rsi, col.accent, { last: true }), [[70, col.down], [30, col.up]]); break;
    case 'macd': hist(a.hist, (h) => alpha(h >= 0 ? col.up : col.down, '99')); add(a.macd, col.accent); add(a.signal, '#f59e0b'); break;
    case 'stoch': guides(add(x.stochK, col.accent, { last: true }), [[80, col.down], [20, col.up]]); add(x.stochD, '#f59e0b'); break;
    case 'srsi': guides(add(x.srsiK, col.accent, { last: true }), [[80, col.down], [20, col.up]]); add(x.srsiD, '#f59e0b'); break;
    case 'adx': guides(add(x.adx, col.fg, { last: true }), [[25, col.text]]); add(x.pdi, col.up, { lineWidth: 1 }); add(x.mdi, col.down, { lineWidth: 1 }); break;
    case 'obv': add(x.obv, col.accent, { last: true }); break;
    case 'mfi': guides(add(x.mfi, col.accent, { last: true }), [[80, col.down], [20, col.up]]); break;
    case 'roc': guides(add(x.roc, col.accent, { last: true }), [[0, col.text]]); break;
    case 'ad': add(x.ad, col.accent, { last: true }); break;
    case 'rvol': guides(hist(x.rvol, (v) => alpha(v >= 1.5 ? '#f59e0b' : col.text, '88')), [[1.5, '#f59e0b']]); break;
  }
}

// ---------------------------------------------------------------- price lines (user)
function addLine(sym, price, label, withAlert) {
  const q = state.quotes[sym];
  const line = { id: uid(), price, label: label || '' };
  if (withAlert) {
    const now = q?.price ?? peekChart(sym, state.tf)?.price;
    const aid = uid();
    state.alerts.push({ id: aid, symbol: sym, type: now != null && price < now ? 'price_below' : 'price_above', value: price, tf: state.tf, repeat: false, active: true });
    line.alertId = aid;
  }
  (state.lines[sym] ||= []).push(line);
  save();
  toast(`Line at ${fmtPx(price)}${withAlert ? ' + alert' : ''} added`);
  redraw();
  renderLinesCard();
}

function redraw() { if (C?.d) renderData(C.d); }

// ---------------------------------------------------------------- view
export function renderChartView(el) {
  const sym = state.symbol;
  const inList = currentList().tickers.includes(sym);
  el.innerHTML = `
    <div class="quote-head"><span class="big num" id="q-px">—</span><span class="chg num" id="q-chg"></span><span id="q-badges"></span></div>
    <div class="small muted" id="q-ext"></div>
    <div class="meta-line" id="q-meta">Loading ${esc(sym)}…</div>
    <div class="actions">
      <button class="btn secondary sm" id="act-list">${inList ? '✓ In list' : '＋ Watchlist'}</button>
      <button class="btn secondary sm" id="act-alert">🔔 Alert</button>
      <button class="btn secondary sm" id="act-port">💼 Portfolio</button>
      <button class="btn secondary sm" id="act-compare">⇄ Compare</button>
      <a class="btn secondary sm" href="#verdict">Verdict ↓</a>
      <button class="btn secondary sm" id="act-mode">${state.settings.simple ? 'Pro mode' : 'Simple mode'}</button> ${info('simple')}
    </div>
    ${tfSeg('chart-tf', state.tf)}
    <details class="ind-panel"><summary>Indicators & overlays</summary>
      ${OVERLAY_GROUPS.map(([g, items]) => `<div class="ind-group"><span class="small muted">${g}</span><div class="toggles">${Object.entries(items).map(([k, v]) => `<button class="toggle ${state.overlays[k] ? 'on' : ''}" data-ov="${k}">${v}</button>`).join('')}</div></div>`).join('')}
      <div class="ind-group"><span class="small muted">Lower panes</span><div class="toolbar">
        ${[0, 1].map((i) => `<select data-pane="${i}" aria-label="Indicator pane ${i + 1}">${Object.entries(PANES).map(([k, v]) => `<option value="${k}" ${state.settings.panes[i] === k ? 'selected' : ''}>${v}</option>`).join('')}</select>`).join('')}
      </div></div>
    </details>
    <div class="chart-box">
      <div class="legend" id="legend"></div>
      <button class="toggle add-line" id="add-line-mode" title="Tap the chart to place a price line">＋ Line</button>
      <div id="c-main"></div>
      <div class="pane-wrap"><span class="pane-label" id="pane-label-0"></span><div id="c-paneA" class="pane"></div></div>
      <div class="pane-wrap"><span class="pane-label" id="pane-label-1"></span><div id="c-paneB" class="pane"></div></div>
    </div>
    <div class="legend-row small" id="ov-legend"></div>
    <div class="card verdict-card" id="verdict"></div>
    <div class="grid2"><div class="card" id="scalper"></div><div class="card" id="mtf-card"><div id="mtf"></div><div id="summary"></div></div></div>
    <div class="grid2"><div class="card" id="signals"></div><div class="card" id="levels"></div></div>
    <div class="card" id="smc"></div>
    <div class="card" id="options"></div>
    <div class="card" id="research"></div>
    <div class="grid2"><div class="card" id="events"></div><div class="card" id="bt"></div></div>
    <div class="grid2"><div class="card" id="lines-card"></div><div class="card" id="notes-card"></div></div>
    <div class="card" id="profile"><h2>Company profile</h2><div class="empty">Loading…</div></div>
    <div class="card" id="news"><h2>News</h2><div class="empty">Loading…</div></div>
    <p class="note">Everything here is computed from free, delayed data. Signals describe what price has done, not what it will do — not financial advice. Manual approval required for every trade.</p>`;

  $('#chart-tf').onclick = (e) => { const b = e.target.closest('button[data-tf]'); if (b) setTf(b.dataset.tf); };
  el.querySelector('.ind-panel').onclick = (e) => {
    const b = e.target.closest('[data-ov]');
    if (!b) return;
    const k = b.dataset.ov;
    state.overlays[k] = !state.overlays[k];
    b.classList.toggle('on', state.overlays[k]);
    save(); redraw();
  };
  el.querySelector('.ind-panel').onchange = (e) => {
    const s = e.target.closest('[data-pane]');
    if (!s) return;
    state.settings.panes[+s.dataset.pane] = s.value; save();
    if (C?.d) fillPane(+s.dataset.pane, C.d);
  };
  $('#add-line-mode').onclick = (e) => {
    if (!C) return;
    C.addMode = !C.addMode;
    e.currentTarget.classList.toggle('on', C.addMode);
    if (C.addMode) toast('Tap the chart at the price you want');
  };
  $('#act-mode').onclick = () => { state.settings.simple = !state.settings.simple; save(); nav.render(); };
  $('#act-list').onclick = () => { if (addToList(sym)) { toast(`Added ${sym} to ${currentList().name}`); $('#act-list').textContent = '✓ In list'; nav.render(); } };
  $('#act-alert').onclick = () => { state.alertDraft = { symbol: sym, tf: state.tf }; nav.go('alerts'); };
  $('#act-port').onclick = () => { state.portDraft = { symbol: sym }; nav.go('portfolio'); };
  $('#act-compare').onclick = () => {
    if (!state.compare.symbols.includes(sym)) state.compare.symbols.unshift(sym);
    state.compare.symbols = state.compare.symbols.slice(0, 8); save();
    nav.go('more', { sub: 'compare' });
  };

  build(sym, state.tf);
  if (!C) return;
  renderVerdict($('#verdict'), { tf: state.tf });
  renderMTF();
  renderLinesCard();
  renderNotesCard();
  loadContext(sym);
  const d = peekChart(sym, state.tf);
  if (d) renderData(d);
}

function setTf(tf) {
  if (tf === state.tf || !C) return;
  state.tf = tf; save();
  C.tf = tf; C.fitted = false;
  document.querySelectorAll('#chart-tf button').forEach((b) => b.classList.toggle('active', b.dataset.tf === state.tf));
  const d = peekChart(C.sym, tf);
  if (d) renderData(d);
  nav.refresh();
  if (desktop.matches) nav.renderSide();
}

export async function loadChart(force = false) {
  if (!C) return;
  const { sym, tf } = C;
  try {
    const d = await getChart(sym, tf, { force });
    if (C && C.sym === sym && C.tf === tf) renderData(d);
  } catch (e) {
    if (C && C.sym === sym) $('#q-meta').innerHTML = `<span class="err">${esc(e.message)}</span>`;
  }
  // Other timeframes feed the multi-timeframe strip, higher-TF trend and trading-style views.
  const want = C.allTf ? TFS : [HIGHER_TF[tf], '1d'].filter(Boolean);
  pool(want.filter((t) => t !== tf), 2, async (t) => { await getChart(sym, t); if (C?.sym === sym) { renderMTF(); scheduleVerdict(); } });
}

// ---------------------------------------------------------------- async context (options, research, news, market)
async function loadContext(sym) {
  if (!C) return; // chart library failed to load — the chart box already shows an error
  const done = (k, v) => { if (C?.sym !== sym) return false; C.ctx[k] = v; scheduleVerdict(); return true; };
  C.ctx.loading = 4;
  const fin = () => { if (C?.sym === sym) { C.ctx.loading--; scheduleVerdict(); } };
  getResearch(sym).then((r) => { if (done('research', r)) renderResearchCard($('#research'), r, r.price); }).catch((e) => { if (C?.sym === sym) renderResearchCard($('#research'), null, null, e.message); }).finally(fin);
  loadOptions(sym).finally(fin);
  getNews(sym).then((n) => { if (done('news', newsSummary(n))) renderNews(n); }).catch((e) => { if (C?.sym === sym) $('#news').innerHTML = `<h2>News</h2><div class="empty">${esc(e.message)}</div>`; }).finally(fin);
  getMarketCtx().then((m) => done('market', m)).catch(() => {}).finally(fin);
  getProfile(sym).then((p) => { if (C?.sym === sym) renderProfile(p); }).catch((e) => { if (C?.sym === sym) $('#profile').innerHTML = `<h2>Company profile</h2><div class="empty">${esc(e.message)}</div>`; });
  getChart(sym, '1d').then((d1) => {
    if (C?.sym !== sym) return;
    const L = d1.bars.length - 1, avgV = d1.bars.slice(-20).reduce((a, b) => a + b.v, 0) / Math.min(20, d1.bars.length);
    C.ctx.liquidity = { avgDollarVol: avgV * d1.bars[L].c };
    C.ctx.period = periodLevels(d1.bars);
    C.ctx.hv = histVol(d1.bars.map((b) => b.c), 20, 252);
    if (C.ctx.chain) renderOptionsCard($('#options'), { sym, chain: C.ctx.chain, oa: C.ctx.optionsA, hv: C.ctx.hv, onExpiry: (dt) => loadOptions(sym, dt) });
    scheduleVerdict();
  }).catch(() => {});
}

async function loadOptions(sym, date) {
  renderOptionsCard($('#options'), { sym });
  try {
    const chain = await getOptions(sym, date);
    if (C?.sym !== sym) return;
    const oa = optionsAnalytics(chain);
    C.ctx.optionsA = oa; C.ctx.chain = chain;
    renderOptionsCard($('#options'), { sym, chain, oa, hv: C.ctx.hv, onExpiry: (dt) => loadOptions(sym, dt) });
    scheduleVerdict();
  } catch (e) {
    if (C?.sym === sym) renderOptionsCard($('#options'), { sym, error: `${e.message}. Options data is available for most US stocks and ETFs.` });
  }
}

let vTimer;
function scheduleVerdict() { clearTimeout(vTimer); vTimer = setTimeout(updateVerdict, 120); }

function updateVerdict() {
  if (!C?.d?.deep?.ok) return;
  const d = C.d, sym = C.sym, tf = C.tf;
  const htf = HIGHER_TF[tf];
  const hs = htf ? state.scan[sym]?.[htf] : null;
  const htfTrend = hs && hs.label !== 'Not enough data' ? (hs.score >= 15 ? 1 : hs.score <= -15 ? -1 : 0) : 0;
  const sc = proScalper(d, d.deep, { htfTrend, htfLabel: htf ? TF_LABEL[htf] : 'Higher TF', cfg: { rvol: state.engine.scalperRvol, minRR: state.risk.minRR }, marketOpen: d.marketOpen });
  const ev = evaluate({
    d, deep: d.deep, scalper: sc, optionsA: C.ctx.optionsA, research: C.ctx.research, news: C.ctx.news, market: C.ctx.market, liquidity: C.ctx.liquidity,
    weights: { ...DEFAULT_WEIGHTS, ...(state.engine.weights || {}) }, thresholds: { ...DEFAULT_THRESHOLDS, ...(state.engine.thresholds || {}) }, risk: state.risk,
  });
  state.signals[`${sym}|${tf}`] = { signal: ev.signal, quality: ev.quality, direction: ev.direction, scalper: sc.signal, ts: Date.now(), full: C.ctx.loading <= 0 };
  renderVerdict($('#verdict'), { tf, ev, hz: horizons(state.scan[sym], C.ctx.research), loading: C.ctx.loading > 0 });
  renderScalper($('#scalper'), { sym, tf, sc });
  $('#q-badges').innerHTML = `${sigBadge(ev.signal, true)}${C.ctx.earnBadge || ''}`;
}

// ---------------------------------------------------------------- main render
function renderData(d) {
  if (!C) return;
  C.d = d;
  const deep = deepAnalyze(d, C.tf);
  const a = d.analysis, off = d.gmtoffset || 0, bars = d.bars, col = C.col, n = bars.length;
  const T = (t) => t + off; // exchange-local time on the axis
  const fade = (c) => alpha(c, '66');
  const O = overlays();

  C.candles.setData(bars.map((b) => {
    const up = b.c >= b.o, base = { time: T(b.t), open: b.o, high: b.h, low: b.l, close: b.c };
    return b.x ? { ...base, color: fade(up ? col.up : col.down), wickColor: fade(up ? col.up : col.down) } : base;
  }));
  C.vol.setData(bars.map((b) => ({ time: T(b.t), value: b.v, color: alpha(b.c >= b.o ? col.up : col.down, b.x ? '22' : '55') })));
  const ser = (arr) => bars.map((b, i) => (arr && arr[i] != null ? { time: T(b.t), value: arr[i] } : { time: T(b.t) }));
  for (const [k, keys] of Object.entries(OVERLAY_KEYS)) for (const s of keys) C.ov[s].setData(O[k] && a.series[s] ? ser(a.series[s]) : []);
  for (const [k, keys] of Object.entries(EXTRA_KEYS)) for (const s of keys) C.ov[s].setData(O[k] && deep.ok ? ser(deep.ext[s]) : []);
  C.ov.avLow.setData(O.avwap && deep.ok ? ser(deep.avwap.low) : []);
  C.ov.avHigh.setData(O.avwap && deep.ok ? ser(deep.avwap.high) : []);
  fillPane(0, d); fillPane(1, d);

  // ---- markers (candles/patterns, structure, sweeps) — must be sorted by time
  const win = n - (desktop.matches ? 120 : 60), win2 = n - (desktop.matches ? 120 : 30);
  const mk = [];
  if (O.markers) for (const e of a.events) {
    if (e.dir === 'neutral' || e.kind === 'gap' || e.i < win) continue;
    const major = e.kind === 'structure' || e.kind === 'divergence' || e.name.includes('cross (50/200)');
    mk.push({ time: T(e.t), position: e.dir === 'bear' ? 'aboveBar' : 'belowBar', color: e.dir === 'bull' ? col.up : col.down, shape: e.dir === 'bull' ? 'arrowUp' : 'arrowDown', size: major ? 1.4 : 0.8, text: major ? SHORT[e.name] || e.name : '' });
  }
  if (deep.ok && O.struct) for (const e of deep.ms.events) if (e.i >= win2) mk.push({ time: T(e.t), position: e.dir === 'bear' ? 'belowBar' : 'aboveBar', color: e.dir === 'bull' ? '#38bdf8' : '#f97316', shape: 'square', size: 0.6, text: e.name });
  if (deep.ok && O.sweeps) for (const e of deep.sweeps) if (e.i >= win2) mk.push({ time: T(e.t), position: e.dir === 'bull' ? 'belowBar' : 'aboveBar', color: '#eab308', shape: 'circle', size: e.status === 'confirmed' ? 1.2 : 0.8, text: e.status === 'confirmed' ? 'Sweep' : 'Sweep?' });
  mk.sort((x, y) => x.time - y.time);
  C.candles.setMarkers(mk);

  // ---- price lines
  C.priceLines.forEach((pl) => C.candles.removePriceLine(pl));
  C.priceLines = [];
  const pl = (price, color, title, style = 1, width = 1, axis = true) => { if (price != null && Number.isFinite(price)) C.priceLines.push(C.candles.createPriceLine({ price, color, lineWidth: width, lineStyle: style, axisLabelVisible: axis, title })); };
  if (O.sr) { a.levels.resistance.slice(0, 2).forEach((l) => pl(l.price, col.down, 'R')); a.levels.support.slice(0, 2).forEach((l) => pl(l.price, col.up, 'S')); }
  if (O.fib && a.fib) a.fib.levels.forEach((l) => pl(l.price, '#a78bfa', `${(l.r * 100).toFixed(1)}%`, 3, 1, false));
  if (O.lines) for (const l of state.lines[C.sym] || []) pl(l.price, col.accent, l.label || (l.alertId ? '🔔' : ''), 0, 2);
  if (deep.ok && O.levels) {
    const s = deep.sess, lv = '#94a3b8';
    pl(s.pdh, lv, 'PDH', 2); pl(s.pdl, lv, 'PDL', 2); pl(s.pmh, '#c084fc', 'PMH', 2); pl(s.pml, '#c084fc', 'PML', 2);
    if (s.orb15) { pl(s.orb15.h, '#22d3ee', 'ORB H', 3, 1, false); pl(s.orb15.l, '#22d3ee', 'ORB L', 3, 1, false); }
    const p = C.ctx.period;
    if (p?.prevWeek) { pl(p.prevWeek.h, '#64748b', 'PWH', 3, 1, false); pl(p.prevWeek.l, '#64748b', 'PWL', 3, 1, false); }
    if (p?.prevMonth) { pl(p.prevMonth.h, '#475569', 'PMoH', 3, 1, false); pl(p.prevMonth.l, '#475569', 'PMoL', 3, 1, false); }
  }
  if (deep.ok && O.vp && deep.vp) { pl(deep.vp.poc, '#f59e0b', 'POC', 0, 2); pl(deep.vp.vah, '#f59e0b', 'VAH', 2); pl(deep.vp.val, '#f59e0b', 'VAL', 2); }

  C.formSeries.forEach((s) => C.main.removeSeries(s));
  C.formSeries = [];
  if (O.forms) for (const fm of a.formations) for (const ln of fm.lines) {
    const s = C.main.addLineSeries({ color: fm.dir === 'bull' ? col.up : fm.dir === 'bear' ? col.down : col.fg, lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
    s.setData([{ time: T(bars[ln.i1].t), value: ln.p1 }, { time: T(bars[ln.i2].t), value: ln.p2 }]);
    C.formSeries.push(s);
  }

  // ---- boxes & bubbles
  const rects = [], bubbles = [];
  if (deep.ok) {
    const px = bars[n - 1].c, dist = (z) => Math.min(Math.abs(z.top - px), Math.abs(z.bottom - px));
    const shownZones = ['demand', 'supply'].flatMap((t) => deep.zones.filter((z) => z.type === t).sort((x, y) => dist(x) - dist(y)).slice(0, desktop.matches ? 3 : 2));
    if (O.zones) for (const z of shownZones) rects.push({ i1: z.i, top: z.top, bottom: z.bottom, cls: z.type, alpha: 0.35 + (z.strength / 100) * 0.65, label: desktop.matches ? `${z.type === 'demand' ? 'Demand' : 'Supply'} ${z.strength}` : '', title: `${z.pattern} · ${z.status}${z.tests ? ` (${z.tests} tests)` : ''} · strength ${z.strength}/100` });
    if (O.ob) for (const o of deep.obs) rects.push({ i1: o.i, top: o.top, bottom: o.bottom, cls: `ob ${o.type}${o.status === 'breaker' ? ' breaker' : ''}`, label: o.status === 'breaker' ? 'Breaker' : 'OB', title: `${o.type} order block (${o.by})${o.status === 'breaker' ? ' — broken, now a breaker' : ''}` });
    if (O.fvg) for (const g of deep.fvg) rects.push({ i1: g.i, top: g.top, bottom: g.bottom, cls: `fvg ${g.type}`, label: 'FVG', title: `${g.type} fair value gap (unfilled)` });
    if (O.absorb) for (const e of deep.abs.events) if (e.i >= win) bubbles.push({ i: e.i, price: e.price, cls: e.dir, size: 8 + (e.strength / 100) * 22, title: `Estimated ${e.dir === 'bull' ? 'bullish' : 'bearish'} absorption · ${e.volRatio.toFixed(1)}× volume, ${e.rangeRatio.toFixed(2)}× ATR range · strength ${e.strength} (OHLCV estimate, not order-flow data)` });
  }
  C.overlay.set({ rects, bubbles });
  $('#ov-legend').innerHTML = deep.ok ? [
    O.zones && `<span><span class="dot" style="background:var(--up)"></span>Demand</span><span><span class="dot" style="background:var(--down)"></span>Supply</span>`,
    O.absorb && '<span>● bubbles = estimated absorption</span>',
    O.sweeps && '<span style="color:#eab308">● Sweep</span>',
    O.struct && '<span style="color:#38bdf8">■ BOS/CHoCH</span>',
  ].filter(Boolean).join('') : '';

  if (!C.fitted && n) {
    C.main.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - (VISIBLE_BARS[C.tf] || 150)), to: n + 3 });
    C.fitted = true;
  }

  renderHeader(d);
  renderPanels(d);
  renderSMC(d);
  renderMTF();
  updateVerdict();
}

function renderHeader(d) {
  const q = state.quotes[d.symbol];
  $('#q-px').textContent = fmtPx(q?.price ?? d.price);
  const chg = $('#q-chg');
  chg.className = `chg num ${clsOf(q?.change)}`;
  chg.textContent = q?.change != null ? `${fmtSigned(q.change)} (${fmtPct(q.changePct)}) today` : '';
  $('#q-ext').innerHTML = q?.ext ? `${q.ext.session === 'pre' ? 'Pre-market' : 'After hours'}: <b class="num">${fmtPx(q.ext.price)}</b> <span class="${clsOf(q.ext.change)}">${fmtSigned(q.ext.change)} (${fmtPct(q.ext.changePct)})</span> · ${fmtTime(q.ext.time, d.timezone)}` : '';
  const vol = q?.volume ? ` · Vol ${fmtBig(q.volume)}` : '';
  $('#q-meta').textContent = `${d.name} · ${d.exchange || ''} · ${d.marketOpen ? 'Market open' : 'Market closed'}${vol} · as of ${fmtTime(d.marketTime, d.timezone)} · ${d.source}${d.prepost ? ' · incl. extended hours (faded candles)' : ''}`;
}

function renderPanels(d) {
  const a = d.analysis, tf = C.tf, bars = d.bars, L = bars.length - 1, x = d.deep?.ext;
  $('#summary').innerHTML = `<h2>Summary · ${TF_LABEL[tf]}</h2>${describe(a, { symbol: d.symbol, tfLabel: TF_LABEL[tf] }).map((p) => `<p class="para">${esc(p)}</p>`).join('')}`;

  const sd = dirOf(a.score);
  $('#signals').innerHTML = `
    <h2>Momentum score · ${TF_LABEL[tf]} ${info('momentum')}</h2>
    <div class="score">
      <span class="val num ${sd === 'bull' ? 'up' : sd === 'bear' ? 'down' : ''}">${a.score > 0 ? '+' : ''}${a.score}</span>
      <div style="flex:1"><div style="font-weight:650;margin-bottom:8px">${esc(a.label)}</div><div class="meter"><i style="left:${(a.score + 100) / 2}%"></i></div></div>
    </div>
    <ul class="sig">${a.signals.map((s) => `<li><span class="ic ${dirCls(s.dir)}">${dirIcon(s.dir)}</span><span>${esc(s.text)}</span><span class="w num">${s.w ? (s.w > 0 ? '+' : '') + s.w : ''}</span></li>`).join('') || '<li class="muted">Not enough data</li>'}</ul>
    <p class="note">Directional technical score (−100…+100) used by the scanner. The MarketPilot verdict above adds structure, options, news, fundamentals and risk.</p>`;

  const st = a.stats;
  const lv = (arr, cls) => (arr.length ? arr.map((l) => `<span class="${cls} num">${fmtPx(l.price)}</span> <span class="muted small">(${l.touches}×)</span>`).join('<br>') : '<span class="muted">none nearby</span>');
  const hi52 = d.fiftyTwoWeekHigh, lo52 = d.fiftyTwoWeekLow;
  const v = (arr, dgt = 1) => (arr?.[L] != null ? arr[L].toFixed(dgt) : '—');
  $('#levels').innerHTML = `
    <h2>Indicators & levels ${info('indicators')}</h2>
    <dl class="kv">
      <dt>Resistance</dt><dd>${lv(a.levels.resistance, 'down')}</dd>
      <dt>Support</dt><dd>${lv(a.levels.support, 'up')}</dd>
      <dt>RSI · Stoch · StochRSI</dt><dd class="num">${v(a.series.rsi)} · ${v(x?.stochK)} · ${v(x?.srsiK)}</dd>
      <dt>ADX (+DI/−DI)</dt><dd class="num">${v(x?.adx)} (${v(x?.pdi)}/${v(x?.mdi)})</dd>
      <dt>MFI · ROC</dt><dd class="num">${v(x?.mfi)} · ${v(x?.roc, 2)}%</dd>
      <dt>EMA 20/50/100/200</dt><dd class="num small">${[x?.ema20, x?.ema50, x?.ema100, x?.ema200].map((e) => (e?.[L] != null ? fmtPx(e[L]) : '—')).join(' / ')}</dd>
      <dt>SMA 20/50/100/200</dt><dd class="num small">${[x?.sma20, a.series.sma50, x?.sma100, a.series.sma200].map((e) => (e?.[L] != null ? fmtPx(e[L]) : '—')).join(' / ')}</dd>
      <dt>ATR (14) ${info('atr')}</dt><dd class="num">${st.atr != null ? `${fmtPx(st.atr)} (${st.atrPct.toFixed(2)}%)` : '—'}</dd>
      <dt>Relative volume ${info('rvol')}</dt><dd class="num">${x?.rvol?.[L] != null ? x.rvol[L].toFixed(2) + '×' : st.volRatio != null ? st.volRatio.toFixed(2) + '×' : '—'}</dd>
      <dt>Historical vol (20)</dt><dd class="num">${d.deep?.hv != null ? (d.deep.hv * 100).toFixed(1) + '%' : '—'}</dd>
      <dt>Change (${RANGE_LABEL[tf]})</dt><dd class="num ${clsOf(st.change)}">${fmtPct(st.change)}</dd>
      ${hi52 && lo52 ? `<dt>52-week range</dt><dd class="num">${fmtPx(lo52)} – ${fmtPx(hi52)}<div class="range"><i style="left:${Math.min(100, Math.max(0, ((st.price - lo52) / (hi52 - lo52)) * 100))}%"></i></div></dd>` : ''}
    </dl>`;

  const evs = a.events.slice(-16).reverse();
  const when = (t) => (isIntraday(tf) ? fmtTime(t, d.timezone) : fmtDate(t));
  $('#events').innerHTML = `<h2>Candles & patterns · ${TF_LABEL[tf]}</h2>
    <ul class="sig">${evs.map((e) => `<li title="${esc(PATTERN_INFO[e.name] || '')}"><span class="ic ${dirCls(e.dir)}">${dirIcon(e.dir)}</span><span>${esc(e.name)}${e.i >= L - 1 ? ' <span class="chip sm">new</span>' : ''}<br><span class="small muted">at ${fmtPx(bars[e.i].c)}${bars[e.i].v && a.series.volAvg[e.i] ? ` · vol ${(bars[e.i].v / a.series.volAvg[e.i]).toFixed(1)}×` : ''}</span></span><span class="w">${when(e.t)}</span></li>`).join('') || '<li class="muted">No patterns detected recently</li>'}</ul>
    <p class="note">A candlestick pattern alone is not a trade signal — check trend, level and volume (the verdict does this).</p>`;
  renderBacktest(d);
}

function renderSMC(d) {
  const el = $('#smc'), deep = d.deep, L = d.bars.length - 1;
  if (!el || !deep?.ok) return;
  const when = (i) => (isIntraday(C.tf) ? fmtTime(d.bars[i].t, d.timezone) : fmtDate(d.bars[i].t));
  const s = deep.sess, p = C.ctx.period, ms = deep.ms;
  el.innerHTML = `<h2>Price action, zones & liquidity · ${TF_LABEL[C.tf]} ${info('structure')}</h2>
    <div class="grid2 tight">
      <div>
        <h3>Market structure</h3>
        <p class="small" style="margin:0 0 6px">Trend: <b class="${ms.state.includes('bull') ? 'up' : ms.state.includes('bear') ? 'down' : ''}">${esc(ms.state)}</b>${ms.zone ? ` · price in <b>${ms.zone}</b> (equilibrium ${fmtPx(ms.range.eq)})` : ''}</p>
        <ul class="sig">${ms.events.slice(-5).reverse().map((e) => `<li><span class="ic ${dirCls(e.dir)}">${dirIcon(e.dir)}</span><span>${e.name} ${e.dir === 'bull' ? 'up' : 'down'} through ${fmtPx(e.level)}</span><span class="w">${when(e.i)}</span></li>`).join('') || '<li class="muted">No breaks of structure yet</li>'}</ul>
        <p class="small muted">Last swings: ${ms.swings.slice(-4).map((x) => `${x.label} ${fmtPx(x.p)}`).join(' · ')}</p>
        <h3>Key levels ${info('levels')}</h3>
        <dl class="kv">
          ${s.pdh != null ? `<dt>Prev. day high / low</dt><dd class="num">${fmtPx(s.pdh)} / ${fmtPx(s.pdl)}</dd>` : ''}
          ${s.pmh != null ? `<dt>Premarket high / low</dt><dd class="num">${fmtPx(s.pmh)} / ${fmtPx(s.pml)}</dd>` : s.pdh != null ? '<dt>Premarket high / low</dt><dd class="small muted">turn on extended hours in Settings</dd>' : ''}
          ${s.orb15 ? `<dt>Opening range (15m)</dt><dd class="num">${fmtPx(s.orb15.l)} – ${fmtPx(s.orb15.h)}${d.bars[L].c > s.orb15.h ? ' <span class="up small">above</span>' : d.bars[L].c < s.orb15.l ? ' <span class="down small">below</span>' : ''}</dd>` : ''}
          ${p?.prevWeek ? `<dt>Prev. week high / low</dt><dd class="num">${fmtPx(p.prevWeek.h)} / ${fmtPx(p.prevWeek.l)}</dd>` : ''}
          ${p?.prevMonth ? `<dt>Prev. month high / low</dt><dd class="num">${fmtPx(p.prevMonth.h)} / ${fmtPx(p.prevMonth.l)}</dd>` : ''}
          ${deep.vp ? `<dt>Volume profile ${info('vp')}</dt><dd class="num small">POC ${fmtPx(deep.vp.poc)} · VAH ${fmtPx(deep.vp.vah)} · VAL ${fmtPx(deep.vp.val)}</dd>` : ''}
          ${deep.fibExt.length ? `<dt>Fib extensions</dt><dd class="num small">${deep.fibExt.map((f) => `${f.r}: ${fmtPx(f.price)}`).join(' · ')}</dd>` : ''}
        </dl>
      </div>
      <div>
        <h3>Supply & demand zones ${info('zones')}</h3>
        <ul class="sig">${deep.zones.map((z) => `<li><span class="ic ${z.type === 'demand' ? 'up' : 'down'}">■</span><span>${z.type === 'demand' ? 'Demand' : 'Supply'} ${fmtPx(z.bottom)}–${fmtPx(z.top)}<br><span class="small muted">${z.pattern} · ${z.status}${z.tests ? ` ${z.tests}×` : ''}</span></span><span class="w">${z.strength}/100</span></li>`).join('') || '<li class="muted">No active zones</li>'}</ul>
        <h3>Liquidity sweeps ${info('sweeps')}</h3>
        <ul class="sig">${deep.sweeps.slice(-5).reverse().map((e) => `<li><span class="ic ${dirCls(e.dir)}">${dirIcon(e.dir)}</span><span>${e.status === 'confirmed' ? 'Confirmed' : 'Potential'} ${e.dir === 'bull' ? 'bullish (sell-side swept)' : 'bearish (buy-side swept)'}<br><span class="small muted">${esc(e.kind)} ${fmtPx(e.level)} · ${e.volRatio.toFixed(1)}× vol</span></span><span class="w">${when(e.i)}</span></li>`).join('') || '<li class="muted">No recent sweeps</li>'}</ul>
        <h3>Absorption <span class="chip sm">estimated</span> ${info('absorption')}</h3>
        <ul class="sig">${deep.abs.events.slice(-4).reverse().map((e) => `<li><span class="ic ${dirCls(e.dir)}">●</span><span>${e.dir === 'bull' ? 'Bullish' : 'Bearish'} at ${fmtPx(e.price)}<br><span class="small muted">${e.volRatio.toFixed(1)}× volume on a ${e.rangeRatio.toFixed(2)}× ATR bar</span></span><span class="w">${e.strength}</span></li>`).join('') || '<li class="muted">None detected recently</li>'}</ul>
        ${deep.abs.zones.length ? `<p class="small">Repeated absorption near ${deep.abs.zones.map((z) => `<b class="${dirCls(z.dir)}">${fmtPx(z.price)}</b> (${z.count}×)`).join(', ')}</p>` : ''}
        ${deep.obs.length ? `<h3>Order blocks</h3><p class="small">${deep.obs.map((o) => `<span class="${o.type === 'bullish' ? 'up' : 'down'}">${o.status === 'breaker' ? 'Breaker' : o.type} ${fmtPx(o.bottom)}–${fmtPx(o.top)}</span>`).join(' · ')}</p>` : ''}
        ${deep.fvg.length ? `<p class="small">Open fair value gaps: ${deep.fvg.map((g) => `<span class="${g.type === 'bullish' ? 'up' : 'down'}">${fmtPx(g.bottom)}–${fmtPx(g.top)}</span>`).join(' · ')}</p>` : ''}
      </div>
    </div>
    <p class="note">Zones, order blocks and absorption are price/volume heuristics from OHLCV bars. They don’t prove institutional activity; true order flow (bid/ask, delta, CVD, icebergs) needs a paid tick-data feed.</p>`;
}

function renderBacktest(d) {
  const stats = eventStats(d.bars, d.analysis.events, [5, 10, 20]).map((s) => ({ ...s, f: finalize(s.h[btHorizon]) })).filter((s) => s.f.n >= 3 && s.dir !== 'neutral').sort((a, b) => b.f.win - a.f.win);
  $('#bt').innerHTML = `
    <h2>How patterns played out · ${esc(d.symbol)} ${TF_LABEL[C.tf]}</h2>
    <div class="seg mini" id="bt-h">${[5, 10, 20].map((h) => `<button data-h="${h}" class="${h === btHorizon ? 'active' : ''}">${h} bars later</button>`).join('')}</div>
    ${stats.length ? `<table class="tbl"><thead><tr><th>Pattern</th><th>Times</th><th>Worked</th><th>Avg move</th></tr></thead><tbody>
      ${stats.slice(0, 10).map((s) => `<tr><td><span class="${dirCls(s.dir)}">${dirIcon(s.dir)}</span> ${esc(s.name)}</td><td class="num">${s.f.n}</td><td class="num ${s.f.win >= 55 ? 'up' : s.f.win <= 45 ? 'down' : ''}">${s.f.win.toFixed(0)}%</td><td class="num ${clsOf(s.f.avg)}">${fmtPct(s.f.avg)}</td></tr>`).join('')}
    </tbody></table>` : '<div class="empty">Not enough occurrences in the loaded history.</div>'}
    <p class="note">“Worked” = price moved in the pattern’s direction ${btHorizon} bars later, over the loaded ${RANGE_LABEL[C.tf]} of history. Small samples are noisy.</p>`;
  $('#bt-h').onclick = (e) => { const b = e.target.closest('[data-h]'); if (b) { btHorizon = +b.dataset.h; renderBacktest(d); } };
}

function renderMTF() {
  const el = $('#mtf');
  if (!el || !C) return;
  const row = state.scan[C.sym] || {};
  const scores = TFS.map((t) => (row[t]?.label !== 'Not enough data' ? row[t]?.score : null)).filter((x) => x != null);
  const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
  const shortT = ['1m', '3m', '5m', '15m'].map((t) => row[t]?.score).filter((x) => x != null), longT = ['1d', '1w', '1mo'].map((t) => row[t]?.score).filter((x) => x != null);
  const sAvg = shortT.length ? shortT.reduce((a, b) => a + b, 0) / shortT.length : null, lAvg = longT.length ? longT.reduce((a, b) => a + b, 0) / longT.length : null;
  const conflict = sAvg != null && lAvg != null && Math.sign(sAvg) !== Math.sign(lAvg) && Math.abs(sAvg) >= 15 && Math.abs(lAvg) >= 15;
  const agree = scores.length >= 5 && (scores.every((s) => s >= 15) || scores.every((s) => s <= -15));
  const missing = TFS.filter((t) => !row[t]).length;
  el.innerHTML = `<h2>All timeframes ${info('mtf')}</h2>
    <div class="mtf-row">${TFS.map((t) => `<button class="toggle ${t === C.tf ? 'on' : ''}" data-mtf="${t}">${TF_LABEL[t]} ${scoreChip(row[t])}</button>`).join('')}</div>
    ${missing && !C.allTf ? `<button class="btn secondary sm" id="mtf-all" style="margin-top:8px">Load all ${missing} other timeframes</button>` : ''}
    <p class="small muted" style="margin:8px 0 12px">Avg ${avg == null ? '…' : (avg > 0 ? '+' : '') + avg}${agree ? ` · <b class="${avg > 0 ? 'up' : 'down'}">all timeframes aligned</b>` : ''}${conflict ? ` · <b class="down">short-term (${sAvg > 0 ? 'up' : 'down'}) conflicts with long-term (${lAvg > 0 ? 'up' : 'down'})</b>` : ''}</p>`;
  el.onclick = (e) => {
    if (e.target.id === 'mtf-all') { C.allTf = true; e.target.disabled = true; e.target.textContent = 'Loading…'; loadChart(); return; }
    const b = e.target.closest('[data-mtf]'); if (b) setTf(b.dataset.mtf);
  };
}

// ---------------------------------------------------------------- lines + notes cards
function renderLinesCard() {
  const el = $('#lines-card');
  if (!el || !C) return;
  const sym = C.sym, lines = state.lines[sym] || [];
  el.innerHTML = `<h2>My price lines</h2>
    <form class="inline-form" id="line-form">
      <input name="price" type="number" step="any" inputmode="decimal" placeholder="Price" required />
      <input name="label" placeholder="Label (optional)" maxlength="24" />
      <label class="check"><input type="checkbox" name="alert" checked /> Alert</label>
      <button class="btn sm" type="submit">Add</button>
    </form>
    ${lines.map((l) => `<div class="item"><div class="grow"><b class="num">${fmtPx(l.price)}</b> ${esc(l.label)} ${l.alertId && state.alerts.some((a) => a.id === l.alertId && a.active) ? '<span class="chip sm">🔔 alert on</span>' : ''}</div><button class="btn danger" data-del-line="${l.id}" aria-label="Delete line">✕</button></div>`).join('') || '<p class="small muted">Draw targets, stops or levels you care about. Tip: tap “＋ Line” on the chart, then tap a price.</p>'}`;
  $('#line-form', el).onsubmit = (e) => {
    e.preventDefault();
    const f = e.target, price = parseFloat(f.price.value);
    if (!Number.isFinite(price) || price <= 0) return toast('Enter a valid price');
    addLine(sym, price, f.label.value.trim(), f.alert.checked);
  };
  el.onclick = (e) => {
    const b = e.target.closest('[data-del-line]');
    if (!b) return;
    const l = lines.find((x) => x.id === b.dataset.delLine);
    state.lines[sym] = lines.filter((x) => x !== l);
    if (l?.alertId) state.alerts = state.alerts.filter((a) => a.id !== l.alertId);
    save(); redraw(); renderLinesCard();
  };
}

function renderNotesCard() {
  const el = $('#notes-card');
  if (!el || !C) return;
  const sym = C.sym, notes = state.notes[sym] || [];
  el.innerHTML = `<h2>Notes & journal</h2>
    <form id="note-form"><textarea name="text" rows="2" placeholder="Why you're watching ${esc(sym)}, entry plan, lessons…" maxlength="2000"></textarea>
    <button class="btn sm" type="submit" style="margin-top:6px">Save note</button></form>
    ${[...notes].reverse().map((n) => `<div class="item note-item"><div class="grow"><div class="pre">${esc(n.text)}</div><div class="small muted">${new Date(n.ts).toLocaleString()} · price ${fmtPx(n.price)}</div></div><button class="btn danger" data-del-note="${n.id}" aria-label="Delete note">✕</button></div>`).join('')}`;
  $('#note-form', el).onsubmit = (e) => {
    e.preventDefault();
    const text = e.target.text.value.trim();
    if (!text) return;
    (state.notes[sym] ||= []).push({ id: uid(), ts: Date.now(), text, price: state.quotes[sym]?.price ?? null });
    save(); renderNotesCard(); toast('Note saved');
  };
  el.onclick = (e) => {
    const b = e.target.closest('[data-del-note]');
    if (!b || !confirm('Delete this note?')) return;
    state.notes[sym] = notes.filter((n) => n.id !== b.dataset.delNote);
    save(); renderNotesCard();
  };
}

// ---------------------------------------------------------------- profile + news
function renderProfile(p) {
  const s = p.stats || {}, now = Date.now() / 1000;
  const next = (p.earnings?.dates || []).filter((t) => t > now - 86400).sort()[0];
  const last = !next ? (p.earnings?.dates || []).filter((t) => t <= now).sort().pop() : null;
  if (next) {
    const days = Math.ceil((next - now) / 86400);
    if (days <= 14) { C.ctx.earnBadge = `<span class="chip ${days <= 7 ? 'bear' : ''}" title="Next earnings">Earnings ${days <= 0 ? 'today' : `in ${days}d`}</span>`; scheduleVerdict(); }
  }
  const watched = new Set(allSymbols());
  const kv = (k, v) => (v == null || v === '—' ? '' : `<dt>${k}</dt><dd class="num">${v}</dd>`);
  const isFund = !!p.fund;
  $('#profile').innerHTML = `<h2>${isFund ? 'Fund profile' : 'Company profile'}</h2>
    <div class="grid2 tight">
      <dl class="kv">
        ${kv('Name', esc(p.name))}
        ${isFund ? kv('Category', esc(p.fund.category || '—')) : kv('Sector', esc([p.sector, p.industry].filter(Boolean).join(' · ') || '—'))}
        ${isFund ? kv('Expense ratio', s.expenseRatio != null ? (s.expenseRatio * 100).toFixed(2) + '%' : null) : kv('Market cap', fmtBig(s.marketCap))}
        ${isFund ? kv('Total assets', fmtBig(s.totalAssets)) : kv('Employees', p.employees ? fmtBig(p.employees) : null)}
        ${isFund ? kv('YTD return', s.ytdReturn != null ? fmtPct(s.ytdReturn * 100) : null) : kv('Country', esc(p.country || ''))}
        ${kv('Beta', s.beta?.toFixed(2))}
        ${kv('Dividend yield', s.dividendYield != null ? (s.dividendYield * 100).toFixed(2) + '%' : null)}
      </dl>
      <dl class="kv">
        ${kv('Next earnings', next ? `${fmtDate(next)}${p.earnings.estimated ? ' (est.)' : ''}` : last ? `not announced (last ${fmtDate(last)})` : null)}
        ${kv('EPS estimate', p.earnings?.epsAvg?.toFixed(2))}
        ${kv('Revenue estimate', p.earnings?.revenueAvg ? fmtBig(p.earnings.revenueAvg) : null)}
        ${kv('Ex-dividend', p.exDividendDate ? fmtDate(p.exDividendDate) : null)}
        ${kv('Avg volume', fmtBig(s.avgVolume))}
        ${kv('50 / 200-day avg', s.fiftyDayAvg ? `${fmtPx(s.fiftyDayAvg)} / ${fmtPx(s.twoHundredDayAvg)}` : null)}
      </dl>
    </div>
    ${isFund && p.fund.holdings.length ? `<h3>Top holdings <span class="muted small">(highlighted = on your lists)</span></h3>
      <div class="bars">${p.fund.holdings.map((h) => `<div class="bar-row ${watched.has(h.symbol) ? 'hl' : ''}" data-go="${esc(h.symbol)}"><span class="bar-label"><b>${esc(h.symbol)}</b> <span class="muted small">${esc(h.name)}</span></span><span class="bar"><i style="width:${Math.min(100, (h.weight / p.fund.holdings[0].weight) * 100)}%"></i></span><span class="num small">${(h.weight * 100).toFixed(2)}%</span></div>`).join('')}</div>` : ''}
    ${isFund && p.fund.sectors?.length ? `<h3>Sectors</h3><div class="bars">${p.fund.sectors.slice(0, 6).map((x) => `<div class="bar-row"><span class="bar-label">${esc(x.name.replace(/_/g, ' '))}</span><span class="bar"><i style="width:${x.weight * 100}%"></i></span><span class="num small">${(x.weight * 100).toFixed(1)}%</span></div>`).join('')}</div>` : ''}
    ${p.summary ? `<details><summary>About ${esc(p.name)}</summary><p class="para small">${esc(p.summary)}</p>${p.website ? `<a href="${safeUrl(p.website)}" target="_blank" rel="noopener noreferrer" class="small">${esc(p.website)}</a>` : ''}</details>` : ''}`;
  $('#profile').onclick = (e) => { const r = e.target.closest('[data-go]'); if (r) nav.go('chart', { symbol: r.dataset.go }); };
}

function renderNews(items) {
  const now = Date.now() / 1000;
  $('#news').innerHTML = `<h2>News & sentiment</h2>${items.length ? items.map((n) => {
    const c = classifyHeadline(n, now);
    return `<a class="news-item" href="${safeUrl(n.link)}" target="_blank" rel="noopener noreferrer">
      ${n.thumb ? `<img src="${safeUrl(n.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer" />` : '<span class="thumb-ph"></span>'}
      <span class="grow"><span class="news-title">${esc(n.title)}</span>
      <span class="small muted">${esc(n.publisher)} · ${ago(n.time)}</span>
      <span class="news-tags"><span class="chip sm ${c.sentiment === 'bullish' ? 'bull' : c.sentiment === 'bearish' ? 'bear' : ''}">${c.sentiment}</span>${c.impact !== 'low' ? `<span class="chip sm">${c.impact} impact</span>` : ''}${c.urgency === 'breaking' ? '<span class="chip sm bear">breaking</span>' : ''}${c.rumor ? '<span class="chip sm">unconfirmed / rumor wording</span>' : ''}</span></span>
    </a>`;
  }).join('') : '<div class="empty">No recent headlines.</div>'}
  <p class="note">Sentiment, impact and urgency come from a keyword classifier on headlines only — read the article before acting.</p>`;
}

export const chartSymbol = () => C?.sym;
