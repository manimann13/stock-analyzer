import { $, $$, state, save, nav, desktop, tickers, loadQuotes, toast, marketSession, REFRESH_OPTIONS } from './core.js';
import { renderWatchlist, renderRows, loadWatchScores } from './views/watchlist.js';
import { renderChartView, loadChart, destroyChart } from './views/chart.js';
import { renderScan, runScan, scanIsStale } from './views/scanner.js';
import { renderAlerts, checkAlerts } from './views/alerts.js';
import { renderPortfolio } from './views/portfolio.js';
import { renderMore, destroyMore } from './views/more.js';
import { renderMarket } from './views/market.js';
import { updatePaperTrades } from './views/paper.js';
import { showHelp } from './help.js';

const TITLES = { watch: 'MarketPilot AI', market: 'Market', scan: 'Scanner', portfolio: 'Portfolio', alerts: 'Alerts', more: 'More' };
const SUB_TITLES = { report: 'Daily report', compare: 'Compare', backtest: 'Backtest lab', overlap: 'ETF overlap', journal: 'Journal', engine: 'Signal engine', sources: 'Data sources', settings: 'Settings' };

// On desktop the watchlist lives in the sidebar, so the "watch" tab shows a chart in the main area.
const mainView = () => (desktop.matches && state.view === 'watch' ? 'chart' : state.view);

function render() {
  const view = mainView();
  if (view === 'chart' && !state.symbol) state.symbol = tickers()[0] || null;
  const tab = state.view === 'chart' ? 'watch' : state.view;
  $$('.tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.view === tab));
  document.body.dataset.view = view;
  document.body.classList.toggle('simple', !!state.settings.simple);
  $('#back').hidden = !((view === 'chart' && !desktop.matches) || (state.view === 'more' && state.sub));
  let title = view === 'chart' ? state.symbol || '' : state.view === 'more' && state.sub ? SUB_TITLES[state.sub] : TITLES[state.view];
  if (desktop.matches) title = view === 'chart' ? `MarketPilot AI · ${state.symbol || ''}` : `MarketPilot AI · ${title}`;
  $('#title').textContent = title;
  document.title = view === 'chart' && state.symbol ? `${state.symbol} · MarketPilot AI` : 'MarketPilot AI';

  if (view !== 'chart') destroyChart();
  if (state.view !== 'more') destroyMore();
  renderSide();

  const main = $('#main');
  main.onclick = null; main.oninput = null; main.onchange = null;
  if (view === 'chart') {
    if (!state.symbol) { main.innerHTML = '<div class="empty">Add a ticker to get started.</div>'; return; }
    renderChartView(main);
  } else if (view === 'watch') renderWatchlist(main);
  else if (view === 'market') renderMarket(main);
  else if (view === 'scan') renderScan(main);
  else if (view === 'portfolio') renderPortfolio(main);
  else if (view === 'alerts') renderAlerts(main);
  else if (view === 'more') renderMore(main);
  window.scrollTo(0, 0);
}

function renderSide() {
  const side = $('#side');
  if (desktop.matches) renderWatchlist(side); else side.innerHTML = '';
}

function go(view, extra = {}) {
  if (view !== 'more') state.sub = null;
  Object.assign(state, extra);
  state.view = view;
  render();
  tick();
}

// ---------------------------------------------------------------- refresh loop + status bar
const status = { last: null, next: null, errors: 0, lastError: null };
let busy = false, timer = null;

async function tick(force = false) {
  if (document.hidden || busy) return;
  busy = true;
  $('#refresh').classList.add('spinning');
  const view = mainView();
  let err = null;
  try {
    const showsList = view === 'watch' || desktop.matches;
    await loadQuotes(force).catch((e) => { err = e; });
    if (updatePaperTrades() && view === 'portfolio') renderPortfolio($('#main'));
    if (showsList) renderRows();
    if (view === 'chart') await loadChart(force);
    if (showsList) await loadWatchScores();
    if (view === 'scan' && !state.scanning && (force || scanIsStale())) runScan(force);
    if (view === 'portfolio' && !document.activeElement?.closest?.('#main form, #main input, #main select')) renderPortfolio($('#main'));
    await checkAlerts().catch(() => {});
  } finally {
    busy = false;
    $('#refresh').classList.remove('spinning');
    if (err) { status.errors++; status.lastError = err.message; if (force) toast(err.message); } else { status.last = Date.now(); status.lastError = null; }
    schedule();
  }
}

function schedule() {
  clearTimeout(timer);
  const sec = state.settings.refreshSec;
  status.next = sec > 0 ? Date.now() + sec * 1000 : null;
  if (sec > 0) timer = setTimeout(() => tick(), sec * 1000);
  paintStatus();
}

function paintStatus() {
  const sess = marketSession();
  const online = navigator.onLine;
  const next = status.next ? Math.max(0, Math.round((status.next - Date.now()) / 1000)) : null;
  const t = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
  $('#status').textContent = status.last ? `Updated ${t(status.last)}` : 'Loading…';
  $('#statusbar').innerHTML = `
    <span class="sb-dot ${online ? (status.lastError ? 'warn' : 'ok') : 'off'}"></span>
    <span>${online ? (status.lastError ? 'Data error' : 'Connected') : 'Offline'}</span>
    <span class="sb-sep">·</span><span>${sess.label}</span>
    <span class="sb-sep">·</span><span title="Free Yahoo Finance data is unofficial and may be delayed">Delayed data</span>
    <span class="sb-sep">·</span><span>${status.last ? `Last ${t(status.last)}` : '—'}</span>
    <span class="sb-sep">·</span><span>${next != null ? `Next in ${next}s` : 'Manual refresh'}</span>
    ${status.errors ? `<span class="sb-sep">·</span><span class="down" title="${status.lastError || ''}">${status.errors} error${status.errors > 1 ? 's' : ''}</span>` : ''}
    <select id="sb-refresh" aria-label="Refresh interval">${REFRESH_OPTIONS.map(([v, l]) => `<option value="${v}" ${state.settings.refreshSec === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
}

nav.go = go;
nav.render = render;
nav.renderSide = renderSide;
nav.refresh = () => tick();
nav.restartTimer = schedule;

// ---------------------------------------------------------------- help popups (ⓘ) — capture phase so row/card handlers don't also fire
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-help]');
  if (!b) return;
  e.preventDefault(); e.stopPropagation();
  showHelp(b.dataset.help);
}, true);

// ---------------------------------------------------------------- pull to refresh (touch devices)
{
  const ind = document.createElement('div');
  ind.className = 'ptr'; ind.textContent = '↻'; ind.setAttribute('aria-hidden', 'true');
  document.body.appendChild(ind);
  let p = null;
  const reset = () => { ind.style.transform = ''; ind.style.opacity = 0; ind.classList.remove('ready'); };
  document.addEventListener('touchstart', (e) => {
    p = window.scrollY <= 0 && e.touches.length === 1 && !e.target.closest('.chart-box, .scan-wrap, .seg, .tiles, input, select, textarea, .help-sheet') ? { y: e.touches[0].clientY, d: 0 } : null;
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (!p) return;
    p.d = e.touches[0].clientY - p.y;
    if (p.d <= 0 || window.scrollY > 0) { reset(); return; }
    const k = Math.min(1, p.d / 80);
    ind.style.opacity = k;
    ind.style.transform = `translate(-50%, ${Math.min(p.d, 90) * 0.6}px) rotate(${k * 300}deg)`;
    ind.classList.toggle('ready', k >= 1);
  }, { passive: true });
  document.addEventListener('touchend', async () => {
    if (!p) return;
    const go = p.d >= 80;
    p = null;
    if (!go) return reset();
    ind.classList.add('spinning');
    await tick(true);
    ind.classList.remove('spinning'); reset();
    toast('Refreshed');
  });
}

// ---------------------------------------------------------------- boot
$$('.tabbar button').forEach((b) => (b.onclick = () => go(b.dataset.view)));
$('#back').onclick = () => (state.view === 'more' && state.sub ? go('more', { sub: null }) : go('watch'));
$('#refresh').onclick = () => tick(true);
$('#statusbar').onchange = (e) => { if (e.target.id === 'sb-refresh') { state.settings.refreshSec = +e.target.value; save(); schedule(); } };
desktop.addEventListener('change', render);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', render);
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
window.addEventListener('online', paintStatus);
window.addEventListener('offline', paintStatus);
window.addEventListener('pagehide', save);
setInterval(() => { if (!document.hidden && !document.activeElement?.matches?.('#sb-refresh')) paintStatus(); }, 1000);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

// Deep links: ?s=NVDA&tf=1h  |  ?view=scan  |  ?view=more&sub=compare
{
  const p = new URLSearchParams(location.search);
  const sym = p.get('s')?.toUpperCase();
  if (p.get('tf') && /^(1m|3m|5m|15m|30m|1h|4h|1d|1w|1mo)$/.test(p.get('tf'))) state.tf = p.get('tf');
  if (sym && /^[A-Z0-9.\-^=]{1,15}$/.test(sym)) { state.symbol = sym; state.view = desktop.matches ? 'watch' : 'chart'; }
  if (['watch', 'market', 'scan', 'portfolio', 'alerts', 'more'].includes(p.get('view'))) { state.view = p.get('view'); state.sub = p.get('sub'); }
}

render();
tick();
