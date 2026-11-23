import { $, $$, state, save, nav, desktop, tickers, loadQuotes, toast } from './core.js';
import { renderWatchlist, renderRows, loadWatchScores } from './views/watchlist.js';
import { renderChartView, loadChart, destroyChart } from './views/chart.js';
import { renderScan, runScan, scanIsStale } from './views/scanner.js';
import { renderAlerts, checkAlerts } from './views/alerts.js';
import { renderPortfolio } from './views/portfolio.js';
import { renderMore, destroyMore } from './views/more.js';

const TITLES = { watch: 'Stock Analyzer', scan: 'Scanner', portfolio: 'Portfolio', alerts: 'Alerts', more: 'More' };
const SUB_TITLES = { compare: 'Compare', backtest: 'Backtest lab', overlap: 'ETF overlap', journal: 'Journal', settings: 'Settings' };

// On desktop the watchlist lives in the sidebar, so the "watch" tab shows a chart in the main area.
const mainView = () => (desktop.matches && state.view === 'watch' ? 'chart' : state.view);

function render() {
  const view = mainView();
  if (view === 'chart' && !state.symbol) state.symbol = tickers()[0] || null;
  const tab = state.view === 'chart' ? 'watch' : state.view;
  $$('.tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.view === tab));
  document.body.dataset.view = view;
  const showBack = (view === 'chart' && !desktop.matches) || (state.view === 'more' && state.sub);
  $('#back').hidden = !showBack;
  let title = view === 'chart' ? state.symbol || '' : state.view === 'more' && state.sub ? SUB_TITLES[state.sub] : TITLES[state.view];
  if (desktop.matches) title = view === 'chart' ? `Stock Analyzer · ${state.symbol || ''}` : `Stock Analyzer · ${title}`;
  $('#title').textContent = title;
  document.title = view === 'chart' && state.symbol ? `${state.symbol} · Stock Analyzer` : 'Stock Analyzer';

  if (view !== 'chart') destroyChart();
  if (!(state.view === 'more')) destroyMore();
  renderSide();

  const main = $('#main');
  main.onclick = null; main.oninput = null;
  if (view === 'chart') {
    if (!state.symbol) { main.innerHTML = '<div class="empty">Add a ticker to get started.</div>'; return; }
    renderChartView(main);
  } else if (view === 'watch') renderWatchlist(main);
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

// ---------------------------------------------------------------- refresh loop
let busy = false;
async function tick(force = false) {
  if (document.hidden || busy) return;
  busy = true;
  $('#refresh').classList.add('spinning');
  const view = mainView();
  let err = null;
  try {
    const showsList = view === 'watch' || desktop.matches;
    await loadQuotes(force).catch((e) => { err = e; });
    if (showsList) renderRows();
    if (view === 'chart') await loadChart(force);
    if (showsList) await loadWatchScores();
    if (view === 'scan' && !state.scanning && (force || scanIsStale())) runScan(force);
    if (view === 'portfolio' && !document.activeElement?.closest?.('#main form, #main input')) renderPortfolio($('#main'));
    await checkAlerts().catch(() => {});
  } finally {
    busy = false;
    $('#refresh').classList.remove('spinning');
    $('#status').textContent = err ? 'Data error' : `Updated ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}`;
    if (err && force) toast(err.message);
  }
}

nav.go = go;
nav.render = render;
nav.renderSide = renderSide;
nav.refresh = () => tick();

// ---------------------------------------------------------------- boot
$$('.tabbar button').forEach((b) => (b.onclick = () => go(b.dataset.view)));
$('#back').onclick = () => (state.view === 'more' && state.sub ? go('more', { sub: null }) : go('watch'));
$('#refresh').onclick = () => tick(true);
desktop.addEventListener('change', render);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', render);
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
window.addEventListener('pagehide', save);
setInterval(tick, 15000);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

// Deep links: ?s=NVDA&tf=1h  |  ?view=scan  |  ?view=more&sub=compare
{
  const p = new URLSearchParams(location.search);
  const sym = p.get('s')?.toUpperCase();
  if (p.get('tf') && ['1m', '5m', '15m', '1h', '1d'].includes(p.get('tf'))) state.tf = p.get('tf');
  if (sym && /^[A-Z0-9.\-^=]{1,15}$/.test(sym)) { state.symbol = sym; state.view = desktop.matches ? 'watch' : 'chart'; }
  if (['watch', 'scan', 'portfolio', 'alerts', 'more'].includes(p.get('view'))) { state.view = p.get('view'); state.sub = p.get('sub'); }
}

render();
tick();
