import {
  $, esc, state, save, nav, TFS, TF_LABEL, VISIBLE_BARS, RANGE_LABEL, tfSeg, scoreChip, fmtPx, fmtPct, fmtSigned, fmtTime, fmtBig, fmtDate,
  ago, dirOf, clsOf, dirCls, dirIcon, getChart, peekChart, getProfile, getNews, pool, toast, uid, allSymbols, addToList, currentList, desktop,
} from '../core.js';
import { describe, PATTERN_INFO } from '../indicators.js';
import { eventStats, finalize } from '../backtest.js';
import { LWC, themeColors, baseOpts, alpha } from '../charts.js';

let C = null;
let btHorizon = 10;

const OVERLAY_KEYS = { ema: ['ema9', 'ema21'], sma: ['sma50', 'sma200'], bb: ['bbU', 'bbM', 'bbL'], vwap: ['vwap'] };
const OVERLAY_LABELS = { ema: 'EMA 9/21', sma: 'SMA 50/200', bb: 'Bollinger', vwap: 'VWAP', sr: 'Support/Resist.', fib: 'Fibonacci', forms: 'Trendlines', lines: 'My lines', markers: 'Pattern markers' };
const SHORT = {
  'Doji': 'Doji', 'Hammer': 'Ham', 'Shooting star': 'SStar', 'Bullish engulfing': 'Engulf', 'Bearish engulfing': 'Engulf', 'Morning star': 'MStar', 'Evening star': 'EStar',
  'Three white soldiers': '3WS', 'Three black crows': '3BC', 'EMA 9/21 bull cross': 'EMA×', 'EMA 9/21 bear cross': 'EMA×', 'Golden cross (50/200)': 'Golden', 'Death cross (50/200)': 'Death',
  'MACD bull cross': 'MACD', 'MACD bear cross': 'MACD', '20-bar breakout': 'BO', '20-bar breakdown': 'BD', 'Gap up': 'Gap', 'Gap down': 'Gap',
  'Bullish RSI divergence': 'RSI div', 'Bearish RSI divergence': 'RSI div', 'Bullish MACD divergence': 'MACD div', 'Bearish MACD divergence': 'MACD div',
  'Double top': 'DTop', 'Double bottom': 'DBot', 'Head & shoulders': 'H&S', 'Inverse head & shoulders': 'iH&S',
};

export function destroyChart() {
  if (!C) return;
  C.main.remove(); C.rsiC.remove(); C.macdC.remove();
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
  };
  const sub = baseOpts(col, { showTime: false, logo: false });
  const rsiC = L.createChart($('#c-rsi'), sub);
  const rsiS = rsiC.addLineSeries({ color: col.accent, lineWidth: 1.5, priceLineVisible: false });
  rsiS.createPriceLine({ price: 70, color: col.down, lineStyle: 2, lineWidth: 1, axisLabelVisible: false });
  rsiS.createPriceLine({ price: 30, color: col.up, lineStyle: 2, lineWidth: 1, axisLabelVisible: false });
  const macdC = L.createChart($('#c-macd'), sub);
  const hist = macdC.addHistogramSeries({ priceLineVisible: false, lastValueVisible: false });
  const mline = macdC.addLineSeries({ color: col.accent, lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false });
  const sline = macdC.addLineSeries({ color: '#f59e0b', lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false });

  const charts = [main, rsiC, macdC];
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

  C = { main, candles, vol, ov, rsiC, rsiS, macdC, hist, mline, sline, priceLines: [], fibLines: [], userLines: [], formSeries: [], sym, tf, fitted: false, col, addMode: false };
}

// ---------------------------------------------------------------- price lines (user)
function addLine(sym, price, label, withAlert) {
  const q = state.quotes[sym];
  const id = uid();
  const line = { id, price, label: label || '' };
  if (withAlert) {
    const now = q?.price ?? peekChart(sym, state.tf)?.price;
    const type = now != null && price < now ? 'price_below' : 'price_above';
    const aid = uid();
    state.alerts.push({ id: aid, symbol: sym, type, value: price, tf: state.tf, repeat: false, active: true });
    line.alertId = aid;
  }
  (state.lines[sym] ||= []).push(line);
  save();
  toast(`Line at ${fmtPx(price)}${withAlert ? ' + alert' : ''} added`);
  redraw();
  renderLinesCard();
}

function redraw() {
  const d = C && peekChart(C.sym, C.tf);
  if (d) renderData(d);
}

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
    </div>
    ${tfSeg('chart-tf', state.tf)}
    <div class="toggles" id="ov">${Object.keys(OVERLAY_LABELS).map((k) => `<button class="toggle ${state.overlays[k] ? 'on' : ''}" data-ov="${k}">${OVERLAY_LABELS[k]}</button>`).join('')}</div>
    <div class="chart-box">
      <div class="legend" id="legend"></div>
      <button class="toggle add-line" id="add-line-mode" title="Tap the chart to place a price line">＋ Line</button>
      <div id="c-main"></div>
      <div style="position:relative"><span class="pane-label">RSI 14</span><div id="c-rsi"></div></div>
      <div style="position:relative"><span class="pane-label">MACD 12/26/9</span><div id="c-macd"></div></div>
    </div>
    <div class="card" id="mtf"></div>
    <div class="card" id="summary"><h2>Summary</h2><div class="empty">Analyzing…</div></div>
    <div class="grid2"><div class="card" id="signals"></div><div class="card" id="levels"></div></div>
    <div class="grid2"><div class="card" id="events"></div><div class="card" id="bt"></div></div>
    <div class="grid2"><div class="card" id="lines-card"></div><div class="card" id="notes-card"></div></div>
    <div class="card" id="profile"><h2>Fundamentals</h2><div class="empty">Loading…</div></div>
    <div class="card" id="news"><h2>News</h2><div class="empty">Loading…</div></div>
    <p class="note">Signals are rules-based technical indicators calculated in your browser. They describe what price has done, not what it will do — not financial advice.</p>`;

  $('#chart-tf').onclick = (e) => { const b = e.target.closest('button[data-tf]'); if (b) setTf(b.dataset.tf); };
  $('#ov').onclick = (e) => {
    const b = e.target.closest('[data-ov]');
    if (!b) return;
    const k = b.dataset.ov;
    state.overlays[k] = !state.overlays[k];
    b.classList.toggle('on', state.overlays[k]);
    save(); redraw();
  };
  $('#add-line-mode').onclick = (e) => {
    if (!C) return;
    C.addMode = !C.addMode;
    e.currentTarget.classList.toggle('on', C.addMode);
    if (C.addMode) toast('Tap the chart at the price you want');
  };
  $('#act-list').onclick = () => {
    if (addToList(sym)) { toast(`Added ${sym} to ${currentList().name}`); $('#act-list').textContent = '✓ In list'; nav.render(); }
  };
  $('#act-alert').onclick = () => { state.alertDraft = { symbol: sym, tf: state.tf }; nav.go('alerts'); };
  $('#act-port').onclick = () => { state.portDraft = { symbol: sym }; nav.go('portfolio'); };
  $('#act-compare').onclick = () => {
    if (!state.compare.symbols.includes(sym)) state.compare.symbols.unshift(sym);
    state.compare.symbols = state.compare.symbols.slice(0, 8); save();
    nav.go('more', { sub: 'compare' });
  };

  build(sym, state.tf);
  renderMTF();
  renderLinesCard();
  renderNotesCard();
  loadProfile(sym);
  loadNews(sym);
  const d = peekChart(sym, state.tf);
  if (d) renderData(d);
}

function setTf(tf) {
  if (tf === state.tf) return;
  state.tf = tf; save();
  if (C) { C.tf = tf; C.fitted = false; }
  $$tf();
  const d = peekChart(C.sym, tf);
  if (d) renderData(d);
  nav.refresh();
  if (desktop.matches) nav.renderSide();
}
function $$tf() {
  document.querySelectorAll('#chart-tf button').forEach((b) => b.classList.toggle('active', b.dataset.tf === state.tf));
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
  pool(TFS.filter((t) => t !== tf), 2, async (t) => { await getChart(sym, t); if (C?.sym === sym) renderMTF(); });
}

function renderData(d) {
  if (!C) return;
  const a = d.analysis, off = d.gmtoffset || 0, bars = d.bars, col = C.col;
  const T = (t) => t + off; // exchange-local time on the axis
  const fade = (c) => alpha(c, '66');

  C.candles.setData(bars.map((b) => {
    const up = b.c >= b.o;
    const base = { time: T(b.t), open: b.o, high: b.h, low: b.l, close: b.c };
    return b.x ? { ...base, color: fade(up ? col.up : col.down), wickColor: fade(up ? col.up : col.down) } : base;
  }));
  C.vol.setData(bars.map((b) => ({ time: T(b.t), value: b.v, color: alpha(b.c >= b.o ? col.up : col.down, b.x ? '22' : '55') })));
  const ser = (arr) => bars.map((b, i) => (arr && arr[i] != null ? { time: T(b.t), value: arr[i] } : { time: T(b.t) }));
  for (const [k, keys] of Object.entries(OVERLAY_KEYS)) for (const s of keys) C.ov[s].setData(state.overlays[k] && a.series[s] ? ser(a.series[s]) : []);
  C.rsiS.setData(ser(a.series.rsi));
  C.mline.setData(ser(a.series.macd));
  C.sline.setData(ser(a.series.signal));
  C.hist.setData(bars.map((b, i) => { const h = a.series.hist?.[i]; return h == null ? { time: T(b.t) } : { time: T(b.t), value: h, color: alpha(h >= 0 ? col.up : col.down, '99') }; }));

  C.candles.setMarkers(state.overlays.markers
    ? a.events.filter((e) => e.dir !== 'neutral' && e.kind !== 'gap' && e.i >= bars.length - (desktop.matches ? 120 : 60)).map((e) => {
      const major = e.kind === 'structure' || e.kind === 'divergence' || e.name.includes('cross (50/200)');
      return {
        time: T(e.t), position: e.dir === 'bear' ? 'aboveBar' : 'belowBar', color: e.dir === 'bull' ? col.up : col.down,
        shape: e.dir === 'bull' ? 'arrowUp' : 'arrowDown', size: major ? 1.4 : 0.8, text: major ? SHORT[e.name] || e.name : '',
      };
    })
    : []);

  for (const arr of [C.priceLines, C.fibLines, C.userLines]) { arr.forEach((pl) => C.candles.removePriceLine(pl)); arr.length = 0; }
  if (state.overlays.sr) {
    for (const l of a.levels.resistance.slice(0, 2)) C.priceLines.push(C.candles.createPriceLine({ price: l.price, color: col.down, lineWidth: 1, lineStyle: 1, axisLabelVisible: true, title: 'R' }));
    for (const l of a.levels.support.slice(0, 2)) C.priceLines.push(C.candles.createPriceLine({ price: l.price, color: col.up, lineWidth: 1, lineStyle: 1, axisLabelVisible: true, title: 'S' }));
  }
  if (state.overlays.fib && a.fib) {
    for (const l of a.fib.levels) C.fibLines.push(C.candles.createPriceLine({ price: l.price, color: '#a78bfa', lineWidth: 1, lineStyle: 3, axisLabelVisible: false, title: `${(l.r * 100).toFixed(1)}%` }));
  }
  if (state.overlays.lines) {
    for (const l of state.lines[C.sym] || []) C.userLines.push(C.candles.createPriceLine({ price: l.price, color: col.accent, lineWidth: 2, lineStyle: 0, axisLabelVisible: true, title: l.label || (l.alertId ? '🔔' : '') }));
  }
  C.formSeries.forEach((s) => C.main.removeSeries(s));
  C.formSeries = [];
  if (state.overlays.forms) {
    for (const fm of a.formations) for (const ln of fm.lines) {
      const s = C.main.addLineSeries({ color: fm.dir === 'bull' ? col.up : fm.dir === 'bear' ? col.down : col.fg, lineWidth: 2, lineStyle: 0, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
      s.setData([{ time: T(bars[ln.i1].t), value: ln.p1 }, { time: T(bars[ln.i2].t), value: ln.p2 }]);
      C.formSeries.push(s);
    }
  }

  if (!C.fitted && bars.length) {
    const n = VISIBLE_BARS[C.tf] || 150;
    C.main.timeScale().setVisibleLogicalRange({ from: Math.max(0, bars.length - n), to: bars.length + 3 });
    C.fitted = true;
  }

  renderHeader(d);
  renderPanels(d);
  renderMTF();
}

function renderHeader(d) {
  const q = state.quotes[d.symbol];
  const price = q?.price ?? d.price;
  $('#q-px').textContent = fmtPx(price);
  const chg = $('#q-chg');
  chg.className = `chg num ${clsOf(q?.change)}`;
  chg.textContent = q?.change != null ? `${fmtSigned(q.change)} (${fmtPct(q.changePct)}) today` : '';
  $('#q-ext').innerHTML = q?.ext ? `${q.ext.session === 'pre' ? 'Pre-market' : 'After hours'}: <b class="num">${fmtPx(q.ext.price)}</b> <span class="${clsOf(q.ext.change)}">${fmtSigned(q.ext.change)} (${fmtPct(q.ext.changePct)})</span> · ${fmtTime(q.ext.time, d.timezone)}` : '';
  $('#q-meta').textContent = `${d.name} · ${d.exchange || ''} · ${d.marketOpen ? 'Market open' : 'Market closed'} · as of ${fmtTime(d.marketTime, d.timezone)} · ${d.source}${d.prepost ? ' · incl. extended hours (faded candles)' : ''}`;
}

function renderPanels(d) {
  const a = d.analysis, tf = C.tf, bars = d.bars, L = bars.length - 1;
  $('#summary').innerHTML = `<h2>Summary · ${TF_LABEL[tf]}</h2>${describe(a, { symbol: d.symbol, tfLabel: TF_LABEL[tf] }).map((p) => `<p class="para">${esc(p)}</p>`).join('')}`;

  const sd = dirOf(a.score);
  $('#signals').innerHTML = `
    <h2>Signal · ${TF_LABEL[tf]}</h2>
    <div class="score">
      <span class="val num ${sd === 'bull' ? 'up' : sd === 'bear' ? 'down' : ''}">${a.score > 0 ? '+' : ''}${a.score}</span>
      <div style="flex:1"><div style="font-weight:650;margin-bottom:8px">${esc(a.label)}</div><div class="meter"><i style="left:${(a.score + 100) / 2}%"></i></div></div>
    </div>
    <ul class="sig">${a.signals.map((s) => `<li><span class="ic ${dirCls(s.dir)}">${dirIcon(s.dir)}</span><span>${esc(s.text)}</span><span class="w num">${s.w ? (s.w > 0 ? '+' : '') + s.w : ''}</span></li>`).join('') || '<li class="muted">Not enough data</li>'}</ul>`;

  const st = a.stats;
  const lv = (arr, cls) => (arr.length ? arr.map((l) => `<span class="${cls} num">${fmtPx(l.price)}</span> <span class="muted small">(${l.touches}×)</span>`).join('<br>') : '<span class="muted">none nearby</span>');
  const fibNear = a.fib ? a.fib.levels.reduce((b, l) => (Math.abs(l.price - st.price) < Math.abs(b.price - st.price) ? l : b)) : null;
  const hi52 = d.fiftyTwoWeekHigh, lo52 = d.fiftyTwoWeekLow;
  $('#levels').innerHTML = `
    <h2>Key levels & stats</h2>
    <dl class="kv">
      <dt>Resistance</dt><dd>${lv(a.levels.resistance, 'down')}</dd>
      <dt>Support</dt><dd>${lv(a.levels.support, 'up')}</dd>
      ${fibNear ? `<dt>Nearest Fibonacci</dt><dd class="num">${(fibNear.r * 100).toFixed(1)}% @ ${fmtPx(fibNear.price)}</dd>` : ''}
      ${a.formations.length ? `<dt>Formation</dt><dd>${a.formations.map((f) => `<span class="${dirCls(f.dir)}">${esc(f.name)}</span> <span class="muted small">${esc(f.state)}</span>`).join('<br>')}</dd>` : ''}
      <dt>RSI (14)</dt><dd class="num">${st.rsi != null ? st.rsi.toFixed(1) : '—'}</dd>
      <dt>ATR (14)</dt><dd class="num">${st.atr != null ? `${fmtPx(st.atr)} (${st.atrPct.toFixed(2)}%)` : '—'}</dd>
      <dt>Volume vs avg</dt><dd class="num">${st.volRatio != null ? st.volRatio.toFixed(2) + '×' : '—'}</dd>
      <dt>Change (${RANGE_LABEL[tf]})</dt><dd class="num ${clsOf(st.change)}">${fmtPct(st.change)}</dd>
      ${hi52 && lo52 ? `<dt>52-week range</dt><dd class="num">${fmtPx(lo52)} – ${fmtPx(hi52)}<div class="range"><i style="left:${Math.min(100, Math.max(0, ((st.price - lo52) / (hi52 - lo52)) * 100))}%"></i></div></dd>` : ''}
    </dl>`;

  const evs = a.events.slice(-16).reverse();
  $('#events').innerHTML = `<h2>Recent patterns · ${TF_LABEL[tf]}</h2>
    <ul class="sig">${evs.map((e) => `<li title="${esc(PATTERN_INFO[e.name] || '')}"><span class="ic ${dirCls(e.dir)}">${dirIcon(e.dir)}</span><span>${esc(e.name)}${e.i >= L - 1 ? ' <span class="chip sm">new</span>' : ''}</span><span class="w">${tf === '1d' ? fmtDate(e.t) : fmtTime(e.t, d.timezone)}</span></li>`).join('') || '<li class="muted">No patterns detected recently</li>'}</ul>`;

  renderBacktest(d);
}

function renderBacktest(d) {
  const stats = eventStats(d.bars, d.analysis.events, [5, 10, 20])
    .map((s) => ({ ...s, f: finalize(s.h[btHorizon]) }))
    .filter((s) => s.f.n >= 3 && s.dir !== 'neutral')
    .sort((a, b) => b.f.win - a.f.win);
  $('#bt').innerHTML = `
    <h2>How patterns played out · ${esc(d.symbol)} ${TF_LABEL[C.tf]}</h2>
    <div class="seg mini" id="bt-h">${[5, 10, 20].map((h) => `<button data-h="${h}" class="${h === btHorizon ? 'active' : ''}">${h} bars later</button>`).join('')}</div>
    ${stats.length ? `<table class="tbl"><thead><tr><th>Pattern</th><th>Times</th><th>Worked</th><th>Avg move</th></tr></thead><tbody>
      ${stats.slice(0, 10).map((s) => `<tr><td><span class="${dirCls(s.dir)}">${dirIcon(s.dir)}</span> ${esc(s.name)}</td><td class="num">${s.f.n}</td><td class="num ${s.f.win >= 55 ? 'up' : s.f.win <= 45 ? 'down' : ''}">${s.f.win.toFixed(0)}%</td><td class="num ${clsOf(s.f.avg)}">${fmtPct(s.f.avg)}</td></tr>`).join('')}
    </tbody></table>` : '<div class="empty">Not enough occurrences in the loaded history.</div>'}
    <p class="note">“Worked” = price moved in the pattern’s direction ${btHorizon} bars later, over the loaded ${RANGE_LABEL[C.tf]} of history. Small samples are noisy. More in More → Backtest lab.</p>`;
  $('#bt-h').onclick = (e) => { const b = e.target.closest('[data-h]'); if (b) { btHorizon = +b.dataset.h; renderBacktest(d); } };
}

function renderMTF() {
  const el = $('#mtf');
  if (!el || !C) return;
  const row = state.scan[C.sym] || {};
  const scores = TFS.map((t) => row[t]?.label !== 'Not enough data' ? row[t]?.score : null).filter((x) => x != null);
  const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
  const agree = scores.length >= 3 && (scores.every((s) => s >= 15) || scores.every((s) => s <= -15));
  el.innerHTML = `<h2>All timeframes</h2>
    <div class="mtf-row">
      ${TFS.map((t) => `<button class="toggle ${t === C.tf ? 'on' : ''}" data-mtf="${t}">${TF_LABEL[t]} ${scoreChip(row[t])}</button>`).join('')}
      <span class="small muted mtf-avg">Avg ${avg == null ? '…' : (avg > 0 ? '+' : '') + avg}${agree ? ` · <b class="${avg > 0 ? 'up' : 'down'}">all timeframes aligned</b>` : ''}</span>
    </div>`;
  el.onclick = (e) => { const b = e.target.closest('[data-mtf]'); if (b) setTf(b.dataset.mtf); };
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
async function loadProfile(sym) {
  let p;
  try { p = await getProfile(sym); } catch (e) { if (C?.sym === sym) $('#profile').innerHTML = `<h2>Fundamentals</h2><div class="empty">${esc(e.message)}</div>`; return; }
  if (C?.sym !== sym) return;
  const s = p.stats || {};
  const now = Date.now() / 1000;
  const next = (p.earnings?.dates || []).filter((t) => t > now - 86400).sort()[0];
  const last = !next ? (p.earnings?.dates || []).filter((t) => t <= now).sort().pop() : null;
  if (next) {
    const days = Math.ceil((next - now) / 86400);
    if (days <= 14) $('#q-badges').innerHTML = `<span class="chip ${days <= 7 ? 'bear' : ''}" title="Next earnings">Earnings ${days <= 0 ? 'today' : `in ${days}d`}</span>`;
  }
  const watched = new Set(allSymbols());
  const kv = (k, v) => (v == null || v === '—' ? '' : `<dt>${k}</dt><dd class="num">${v}</dd>`);
  const isFund = !!p.fund;
  $('#profile').innerHTML = `<h2>${isFund ? 'Fund profile' : 'Fundamentals'}</h2>
    <div class="grid2 tight">
      <dl class="kv">
        ${kv('Name', esc(p.name))}
        ${isFund ? kv('Category', esc(p.fund.category || '—')) : kv('Sector', esc([p.sector, p.industry].filter(Boolean).join(' · ') || '—'))}
        ${isFund ? kv('Expense ratio', s.expenseRatio != null ? (s.expenseRatio * 100).toFixed(2) + '%' : null) : kv('Market cap', fmtBig(s.marketCap))}
        ${isFund ? kv('Total assets', fmtBig(s.totalAssets)) : kv('P/E (ttm / fwd)', `${s.trailingPE?.toFixed(1) ?? '—'} / ${s.forwardPE?.toFixed(1) ?? '—'}`)}
        ${isFund ? kv('YTD return', s.ytdReturn != null ? fmtPct(s.ytdReturn * 100) : null) : kv('EPS (ttm / fwd)', `${s.epsTrailing?.toFixed(2) ?? '—'} / ${s.epsForward?.toFixed(2) ?? '—'}`)}
        ${kv('Beta', s.beta?.toFixed(2))}
        ${kv('Dividend yield', s.dividendYield != null ? (s.dividendYield * 100).toFixed(2) + '%' : null)}
      </dl>
      <dl class="kv">
        ${kv('Next earnings', next ? `${fmtDate(next)}${p.earnings.estimated ? ' (est.)' : ''}` : last ? `not announced (last ${fmtDate(last)})` : null)}
        ${kv('EPS estimate', p.earnings?.epsAvg?.toFixed(2))}
        ${kv('Revenue estimate', p.earnings?.revenueAvg ? fmtBig(p.earnings.revenueAvg) : null)}
        ${kv('Ex-dividend', p.exDividendDate ? fmtDate(p.exDividendDate) : null)}
        ${kv('Avg volume', fmtBig(s.avgVolume))}
        ${kv('Short % float', s.sharesShort != null ? (s.sharesShort * 100).toFixed(2) + '%' : null)}
        ${kv('50 / 200-day avg', s.fiftyDayAvg ? `${fmtPx(s.fiftyDayAvg)} / ${fmtPx(s.twoHundredDayAvg)}` : null)}
      </dl>
    </div>
    ${isFund && p.fund.holdings.length ? `<h3>Top holdings <span class="muted small">(highlighted = on your lists)</span></h3>
      <div class="bars">${p.fund.holdings.map((h) => `<div class="bar-row ${watched.has(h.symbol) ? 'hl' : ''}" data-go="${esc(h.symbol)}"><span class="bar-label"><b>${esc(h.symbol)}</b> <span class="muted small">${esc(h.name)}</span></span><span class="bar"><i style="width:${Math.min(100, (h.weight / p.fund.holdings[0].weight) * 100)}%"></i></span><span class="num small">${(h.weight * 100).toFixed(2)}%</span></div>`).join('')}</div>` : ''}
    ${isFund && p.fund.sectors?.length ? `<h3>Sectors</h3><div class="bars">${p.fund.sectors.slice(0, 6).map((x) => `<div class="bar-row"><span class="bar-label">${esc(x.name.replace(/_/g, ' '))}</span><span class="bar"><i style="width:${x.weight * 100}%"></i></span><span class="num small">${(x.weight * 100).toFixed(1)}%</span></div>`).join('')}</div>` : ''}
    ${p.summary ? `<details><summary>About ${esc(p.name)}</summary><p class="para small">${esc(p.summary)}</p>${p.website ? `<a href="${esc(p.website)}" target="_blank" rel="noopener noreferrer" class="small">${esc(p.website)}</a>` : ''}</details>` : ''}`;
  $('#profile').onclick = (e) => { const r = e.target.closest('[data-go]'); if (r) nav.go('chart', { symbol: r.dataset.go }); };
}

async function loadNews(sym) {
  let items;
  try { items = await getNews(sym); } catch (e) { if (C?.sym === sym) $('#news').innerHTML = `<h2>News</h2><div class="empty">${esc(e.message)}</div>`; return; }
  if (C?.sym !== sym) return;
  $('#news').innerHTML = `<h2>News</h2>${items.length ? items.map((n) => `
    <a class="news-item" href="${esc(n.link)}" target="_blank" rel="noopener noreferrer">
      ${n.thumb ? `<img src="${esc(n.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer" />` : '<span class="thumb-ph"></span>'}
      <span class="grow"><span class="news-title">${esc(n.title)}</span><span class="small muted">${esc(n.publisher)} · ${ago(n.time)}</span></span>
    </a>`).join('') : '<div class="empty">No recent headlines.</div>'}`;
}

export const chartSymbol = () => C?.sym;
