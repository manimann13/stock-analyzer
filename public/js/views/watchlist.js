import {
  $, $$, esc, state, save, tickers, currentList, addToList, tfSeg, scoreChip, fmtPx, fmtPct, clsOf, drawSpark,
  searchBox, nav, uid, toast, pool, getChart, desktop,
} from '../core.js';
import { deepAnalyze, HIGHER_TF } from '../deep.js';
import { proScalper } from '../scalper.js';
import { evaluate, DEFAULT_WEIGHTS, DEFAULT_THRESHOLDS } from '../signal.js';
import { sigBadge } from './report.js';

let editing = false;

const SORTS = { custom: 'My order', change: '% change', score: 'Signal score', name: 'Name' };

function sorted() {
  const list = [...tickers()];
  const q = (s) => state.quotes[s] || {};
  const sc = (s) => state.scan[s]?.[state.tf]?.score ?? -999;
  switch (state.settings.sort) {
    case 'change': return list.sort((a, b) => (q(b).changePct ?? -999) - (q(a).changePct ?? -999));
    case 'score': return list.sort((a, b) => sc(b) - sc(a));
    case 'name': return list.sort((a, b) => a.localeCompare(b));
    default: return list;
  }
}

function extLine(q) {
  if (!q.ext) return '';
  const label = q.ext.session === 'pre' ? 'Pre' : 'After';
  return `<div class="small muted ext">${label} ${fmtPx(q.ext.price)} <span class="${clsOf(q.ext.changePct)}">${fmtPct(q.ext.changePct)}</span></div>`;
}

const sigFor = (sym) => {
  const s = state.signals[`${sym}|${state.tf}`];
  return s ? `<span title="MarketPilot verdict on ${state.tf}${s.full ? '' : ' (technical + macro data; open the chart for the full verdict)'} · quality ${s.quality}/100">${sigBadge(s.signal, true)}</span>` : '';
};

// Technical-only verdict for each watchlist ticker (options/news/fundamentals load when you open the chart).
function quickVerdict(sym, d) {
  const key = `${sym}|${state.tf}`, prev = state.signals[key];
  if (prev?.full && Date.now() - prev.ts < 300e3) return;
  const deep = deepAnalyze(d, state.tf);
  if (!deep.ok) return;
  const htf = HIGHER_TF[state.tf], hs = htf ? state.scan[sym]?.[htf] : null;
  const sc = proScalper(d, deep, { htfTrend: hs ? (hs.score >= 15 ? 1 : hs.score <= -15 ? -1 : 0) : 0, cfg: { rvol: state.engine.scalperRvol, minRR: state.risk.minRR }, marketOpen: d.marketOpen });
  const ev = evaluate({ d, deep, scalper: sc, market: state.market, weights: { ...DEFAULT_WEIGHTS, ...(state.engine.weights || {}) }, thresholds: { ...DEFAULT_THRESHOLDS, ...(state.engine.thresholds || {}) }, risk: state.risk });
  state.signals[key] = { signal: ev.signal, quality: ev.quality, direction: ev.direction, ts: Date.now(), full: false };
}

function rowHTML(sym, i, n) {
  const q = state.quotes[sym] || {};
  const sc = state.scan[sym]?.[state.tf];
  const sel = (state.view === 'chart' || (desktop.matches && state.view === 'watch')) && state.symbol === sym ? 'selected' : '';
  const edit = editing ? `<div class="row-edit">
      <button class="icon-btn sm" data-up="${esc(sym)}" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button>
      <button class="icon-btn sm" data-down="${esc(sym)}" ${i === n - 1 ? 'disabled' : ''} aria-label="Move down">↓</button>
      <button class="icon-btn sm danger" data-rm="${esc(sym)}" aria-label="Remove">✕</button></div>` : '';
  return `<div class="row ${sel} ${editing ? 'editing' : ''}" data-sym="${esc(sym)}" role="button" tabindex="0">
      <div style="min-width:0"><div class="sym">${esc(sym)} ${sigFor(sym)}${scoreChip(sc)}</div><div class="name">${q.error ? `<span class="err">${esc(q.error)}</span>` : esc(q.name || '')}</div></div>
      ${editing ? '' : `<canvas class="spark" data-spark="${esc(sym)}"></canvas>`}
      ${editing ? edit : `<div class="px num"><div class="p">${fmtPx(q.price)}</div><div class="small ${clsOf(q.changePct)}">${fmtPct(q.changePct)}</div>${extLine(q)}</div>`}
    </div>`;
}

export function renderRows(root = document) {
  $$('#wl', root).forEach((wl) => {
    const list = sorted();
    wl.innerHTML = list.map((s, i) => rowHTML(s, i, list.length)).join('') || '<div class="empty">This list is empty — search above to add tickers.</div>';
    $$('[data-spark]', wl).forEach((cv) => { const q = state.quotes[cv.dataset.spark]; drawSpark(cv, q?.spark, q?.prevClose); });
  });
}

export function renderWatchlist(el) {
  const lists = state.lists;
  el.innerHTML = `
    <div class="section-head">
      <select id="list-sel" class="list-sel" aria-label="Watchlist">
        ${lists.map((l) => `<option value="${esc(l.id)}" ${l.id === currentList().id ? 'selected' : ''}>${esc(l.name)} (${l.tickers.length})</option>`).join('')}
        <option value="__new">＋ New list…</option>
      </select>
      <div class="head-actions">
        <button class="btn secondary sm" id="list-menu" aria-label="List options">⋯</button>
        <button class="btn secondary sm" id="wl-edit">${editing ? 'Done' : 'Edit'}</button>
      </div>
    </div>
    <div id="wl-search"></div>
    <div class="toolbar">
      ${tfSeg('watch-tf', state.tf)}
      <select id="wl-sort" aria-label="Sort">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${state.settings.sort === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
    </div>
    <div class="list" id="wl"></div>
    <p class="note">Chips = rules-based signal score (−100…+100) on the selected timeframe. ${state.settings.extended ? 'Pre-market/after-hours prices shown when trading.' : ''}</p>`;
  renderRows(el);

  searchBox($('#wl-search', el), {
    placeholder: 'Add ticker — e.g. AMZN or “broadcom”',
    onPick: async (sym) => {
      if (!addToList(sym)) return toast(`${sym} is already in ${currentList().name}`);
      toast(`Added ${sym} to ${currentList().name}`);
      renderWatchlist(el);
      nav.refresh();
    },
  });

  $('#list-sel', el).onchange = (e) => {
    if (e.target.value === '__new') {
      const name = prompt('Name for the new list', `List ${state.lists.length + 1}`);
      if (name?.trim()) { const id = uid(); state.lists.push({ id, name: name.trim().slice(0, 40), tickers: [] }); state.listId = id; save(); }
    } else { state.listId = e.target.value; save(); }
    nav.render(); nav.refresh();
  };
  $('#list-menu', el).onclick = () => {
    const l = currentList();
    const action = prompt(`List “${l.name}”: type a new name to rename it, or type DELETE to delete the list.`, l.name);
    if (!action || action === l.name) return;
    if (action === 'DELETE') {
      if (state.lists.length === 1) return toast('You need at least one list');
      state.lists = state.lists.filter((x) => x.id !== l.id); state.listId = state.lists[0].id;
    } else l.name = action.trim().slice(0, 40);
    save(); nav.render();
  };
  $('#wl-edit', el).onclick = () => { editing = !editing; renderWatchlist(el); };
  $('#wl-sort', el).onchange = (e) => { state.settings.sort = e.target.value; save(); renderRows(el); };
  $('#watch-tf', el).onclick = (e) => {
    const b = e.target.closest('button[data-tf]');
    if (!b || b.dataset.tf === state.tf) return;
    state.tf = b.dataset.tf; save(); nav.render(); nav.refresh();
  };
  $('#wl', el).onclick = (e) => {
    const t = currentList().tickers;
    const up = e.target.closest('[data-up]'), down = e.target.closest('[data-down]'), rm = e.target.closest('[data-rm]');
    const swap = (i, j) => { [t[i], t[j]] = [t[j], t[i]]; };
    if (up || down || rm) {
      if (state.settings.sort !== 'custom') { state.settings.sort = 'custom'; }
      const sym = (up || down || rm).dataset.up || (up || down || rm).dataset.down || (up || down || rm).dataset.rm;
      const i = t.indexOf(sym);
      if (up && i > 0) swap(i, i - 1);
      if (down && i < t.length - 1) swap(i, i + 1);
      if (rm) t.splice(i, 1);
      save(); renderWatchlist(el);
      return;
    }
    const r = e.target.closest('.row');
    if (r && !editing) nav.go('chart', { symbol: r.dataset.sym });
  };
  $('#wl', el).onkeydown = (e) => { if (e.key === 'Enter') { const r = e.target.closest('.row'); if (r && !editing) nav.go('chart', { symbol: r.dataset.sym }); } };
}

export async function loadWatchScores() {
  await pool(tickers(), 4, async (s) => { const d = await getChart(s, state.tf); quickVerdict(s, d); });
  renderRows();
}
