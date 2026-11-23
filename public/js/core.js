// Shared state, persistence, data access and UI helpers.
import { analyze } from './indicators.js';

// ---------------------------------------------------------------- constants
export const TFS = ['1m', '5m', '15m', '1h', '1d'];
export const TF_LABEL = { '1m': '1m', '5m': '5m', '15m': '15m', '1h': '1H', '1d': '1D' };
export const TTL = { '1m': 20e3, '5m': 45e3, '15m': 60e3, '1h': 120e3, '1d': 300e3 };
export const VISIBLE_BARS = { '1m': 180, '5m': 156, '15m': 130, '1h': 120, '1d': 180 };
export const RANGE_LABEL = { '1m': '5 days', '5m': '1 month', '15m': '1 month', '1h': '6 months', '1d': '2 years' };
export const DEFAULT_TICKERS = ['ANT', 'SKHY', 'NVDA', 'MSFT', 'GOOGL', 'META', 'SPCX', 'QQQM', 'FAI', 'AVGO'];
export const SYM_RE = /^[A-Z0-9.\-^=]{1,15}$/;
export const PALETTE = ['#5b8def', '#f59e0b', '#22c38e', '#ec4899', '#8b5cf6', '#06b6d4', '#ef4444', '#84cc16', '#eab308', '#14b8a6', '#f97316', '#a855f7'];

// ---------------------------------------------------------------- dom + format utils
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const desktop = matchMedia('(min-width: 900px)');
export const uid = () => Math.random().toString(36).slice(2, 10);

export const fmtPx = (x, d) => (x == null || !Number.isFinite(x) ? '—' : x.toLocaleString(undefined, { minimumFractionDigits: d ?? 2, maximumFractionDigits: d ?? (Math.abs(x) < 1 ? 4 : 2) }));
export const fmtPct = (x, d = 2) => (x == null || !Number.isFinite(x) ? '—' : `${x >= 0 ? '+' : ''}${x.toFixed(d)}%`);
export const fmtSigned = (x) => (x == null || !Number.isFinite(x) ? '—' : `${x >= 0 ? '+' : '−'}${fmtPx(Math.abs(x))}`);
export const fmtMoney = (x, cur = 'USD') => {
  if (x == null || !Number.isFinite(x)) return '—';
  try { return x.toLocaleString(undefined, { style: 'currency', currency: cur || 'USD', maximumFractionDigits: 2 }); } catch { return fmtPx(x); }
};
export const fmtBig = (x) => {
  if (x == null || !Number.isFinite(x)) return '—';
  const a = Math.abs(x);
  return a >= 1e12 ? (x / 1e12).toFixed(2) + 'T' : a >= 1e9 ? (x / 1e9).toFixed(2) + 'B' : a >= 1e6 ? (x / 1e6).toFixed(2) + 'M' : a >= 1e3 ? (x / 1e3).toFixed(1) + 'K' : x.toFixed(0);
};
export const fmtTime = (t, tz) => {
  try { return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: tz || 'America/New_York', timeZoneName: 'short' }).format(new Date(t * 1000)); } catch { return new Date(t * 1000).toLocaleString(); }
};
export const fmtDate = (t) => new Date(t * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
export const ago = (t) => {
  const s = Date.now() / 1000 - t;
  return s < 90 ? 'just now' : s < 3600 ? `${Math.round(s / 60)}m ago` : s < 86400 ? `${Math.round(s / 3600)}h ago` : `${Math.round(s / 86400)}d ago`;
};
export const dirOf = (s) => (s == null ? '' : s >= 15 ? 'bull' : s <= -15 ? 'bear' : '');
export const clsOf = (x) => (x == null ? '' : x >= 0 ? 'up' : 'down');
export const dirCls = (d) => (d === 'bull' ? 'up' : d === 'bear' ? 'down' : 'muted');
export const dirIcon = (d) => (d === 'bull' ? '▲' : d === 'bear' ? '▼' : '•');
export const scoreChip = (sc) => (sc?.label === 'Not enough data'
  ? '<span class="chip" title="Not enough history yet">n/a</span>'
  : sc ? `<span class="chip ${dirOf(sc.score)}" title="${esc(sc.label)}">${sc.score > 0 ? '+' : ''}${sc.score}</span>` : '<span class="chip">·</span>');

export function tfSeg(id, current) {
  return `<div class="seg" id="${id}">${TFS.map((t) => `<button data-tf="${t}" class="${t === current ? 'active' : ''}">${TF_LABEL[t]}</button>`).join('')}</div>`;
}

export async function pool(items, n, fn) {
  const q = [...items];
  await Promise.all(Array.from({ length: Math.min(n, q.length) }, async () => {
    while (q.length) { const it = q.shift(); try { await fn(it); } catch { /* per-item errors surface elsewhere */ } }
  }));
}

let toastTimer;
export function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3500);
}

export async function notify(title, body) {
  toast(`🔔 ${title} — ${body}`);
  navigator.vibrate?.(200);
  try {
    if ('Notification' in window && Notification.permission === 'granted') {
      const reg = await navigator.serviceWorker?.getRegistration();
      if (reg) await reg.showNotification(title, { body, icon: 'icons/icon-192.png', tag: `${title}-${Date.now()}` });
      else new Notification(title, { body });
    }
  } catch { /* the in-app toast already showed */ }
}

export function download(filename, text, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------------------------------------------------------------- persistence
export const store = {
  get(k, d) { try { const v = localStorage.getItem('sa:' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('sa:' + k, JSON.stringify(v)); } catch { /* storage full or private mode */ } },
};

const PERSIST = ['lists', 'listId', 'alerts', 'alertLog', 'overlays', 'tf', 'portfolio', 'notes', 'lines', 'settings', 'compare'];
const DEFAULTS = () => ({
  lists: [{ id: 'main', name: 'My list', tickers: store.get('tickers', [...DEFAULT_TICKERS]) }],
  listId: 'main',
  alerts: [],
  alertLog: [],
  overlays: { ema: true, sma: true, bb: false, vwap: true, sr: true, markers: true, fib: false, forms: true, lines: true },
  tf: '5m',
  portfolio: { lots: [], targets: {}, cash: 0 },
  notes: {},
  lines: {},
  settings: { extended: false, sort: 'custom', notifyAlerts: true },
  compare: { symbols: ['NVDA', 'MSFT', 'QQQM', 'FAI'], range: '6M', bench: 'QQQM' },
});

export const state = {
  ...Object.fromEntries(Object.entries(DEFAULTS()).map(([k, d]) => [k, store.get(k, d)])),
  view: 'watch', sub: null, symbol: null,
  quotes: {}, quotesTs: 0, scan: {}, errors: {}, scanning: false,
};
// fill in keys added in newer versions
for (const [k, d] of Object.entries(DEFAULTS())) if (d && typeof d === 'object' && !Array.isArray(d)) state[k] = { ...d, ...state[k] };
if (!state.lists.length) state.lists = DEFAULTS().lists;

export const flags = { noSave: false }; // set while erasing so the unload handler can't write data back
export function save() { if (flags.noSave) return; for (const k of PERSIST) store.set(k, k === 'alertLog' ? state.alertLog.slice(0, 100) : state[k]); }

export function exportData() { return JSON.stringify({ app: 'stock-analyzer', version: 2, exportedAt: new Date().toISOString(), ...Object.fromEntries(PERSIST.map((k) => [k, state[k]])) }, null, 2); }
export function importData(text) {
  const j = JSON.parse(text);
  if (j.app !== 'stock-analyzer') throw new Error('Not a Stock Analyzer backup');
  for (const k of PERSIST) if (j[k] !== undefined) state[k] = j[k];
  for (const [k, d] of Object.entries(DEFAULTS())) if (d && typeof d === 'object' && !Array.isArray(d)) state[k] = { ...d, ...state[k] };
  state.quotesTs = 0;
  save();
}

export const currentList = () => state.lists.find((l) => l.id === state.listId) || state.lists[0];
export const tickers = () => currentList().tickers;
export function allSymbols() {
  const s = new Set();
  for (const l of state.lists) l.tickers.forEach((t) => s.add(t));
  for (const l of state.portfolio.lots) s.add(l.symbol);
  for (const a of state.alerts) s.add(a.symbol);
  return [...s];
}

export function addToList(sym, listId = state.listId) {
  const l = state.lists.find((x) => x.id === listId);
  if (!l || l.tickers.includes(sym)) return false;
  l.tickers.push(sym); state.quotesTs = 0; save();
  return true;
}

// ---------------------------------------------------------------- navigation bus (wired up in app.js)
export const nav = { go: () => {}, render: () => {}, refresh: () => {} };

// ---------------------------------------------------------------- data access
const cache = new Map();
const inflight = new Map();

export async function getJSON(url) {
  const r = await fetch(url);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
  return j;
}

function cached(key, ttl, loader, force = false) {
  const c = cache.get(key);
  if (!force && c && Date.now() - c.ts < ttl) return Promise.resolve(c.data);
  if (inflight.has(key)) return inflight.get(key);
  const p = loader().then((d) => { cache.set(key, { data: d, ts: Date.now() }); return d; }).finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}
export const peek = (key) => cache.get(key)?.data;

export const chartKey = (sym, tf, range) => `chart|${sym}|${tf}|${tf !== '1d' && state.settings.extended ? 'x' : ''}|${range || ''}`;

export function getChart(sym, tf, { force = false, range = null } = {}) {
  const key = chartKey(sym, tf, range);
  const ext = tf !== '1d' && state.settings.extended;
  const url = `/api/chart?symbol=${encodeURIComponent(sym)}&interval=${tf}${ext ? '&prepost=1' : ''}${range ? `&range=${range}` : ''}`;
  return cached(key, range ? 3600e3 : TTL[tf], () => getJSON(url).then((d) => {
    d.analysis = analyze(d.bars, { intraday: tf !== '1d', gmtoffset: d.gmtoffset });
    if (!range) {
      const L = d.bars.length - 1;
      (state.scan[sym] ||= {})[tf] = { score: d.analysis.score, label: d.analysis.label, ts: Date.now(), recent: d.analysis.events.filter((e) => e.i >= L - 1) };
    }
    delete state.errors[`${sym}|${tf}`];
    return d;
  }).catch((e) => { state.errors[`${sym}|${tf}`] = e.message; throw e; }), force);
}
export const peekChart = (sym, tf) => peek(chartKey(sym, tf));

export async function loadQuotes(force = false, extra = []) {
  const syms = [...new Set([...allSymbols(), ...extra])];
  if (!syms.length) return;
  const missing = extra.some((s) => !state.quotes[s]);
  if (!force && !missing && Date.now() - state.quotesTs < 25e3) return;
  const chunks = [];
  for (let i = 0; i < syms.length; i += 50) chunks.push(syms.slice(i, i + 50));
  await Promise.all(chunks.map(async (c) => {
    const j = await getJSON(`/api/quotes?symbols=${c.map(encodeURIComponent).join(',')}`);
    for (const q of j.quotes) state.quotes[q.symbol] = q;
  }));
  state.quotesTs = Date.now();
}

export const searchSymbols = (q) => cached(`search|${q.toLowerCase()}`, 3600e3, () => getJSON(`/api/search?q=${encodeURIComponent(q)}&quotes=8`).then((j) => j.quotes));
export const getNews = (sym) => cached(`news|${sym}`, 600e3, () => getJSON(`/api/search?q=${encodeURIComponent(sym)}&quotes=0&news=12`).then((j) => j.news));
export const getProfile = (sym) => cached(`profile|${sym}`, 3600e3, () => getJSON(`/api/profile?symbol=${encodeURIComponent(sym)}`));

// ---------------------------------------------------------------- reusable ticker search box
// Renders an input with live suggestions (search by symbol or company name).
export function searchBox(container, { placeholder = 'Search ticker or company', onPick, buttonLabel = 'Add' } = {}) {
  container.classList.add('search');
  container.innerHTML = `
    <div class="search-row">
      <input type="search" placeholder="${esc(placeholder)}" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go" />
      <button class="btn" type="button">${esc(buttonLabel)}</button>
    </div>
    <div class="suggest" hidden></div>`;
  const input = $('input', container), btn = $('button', container), box = $('.suggest', container);
  let timer, seq = 0, items = [];
  const close = () => { box.hidden = true; };
  const pick = async (sym) => {
    sym = String(sym || '').trim().toUpperCase();
    if (!SYM_RE.test(sym)) return toast('Type a ticker or pick a suggestion');
    btn.disabled = true;
    try {
      const j = await getJSON(`/api/quotes?symbols=${encodeURIComponent(sym)}`);
      if (j.quotes[0]?.error) throw new Error(j.quotes[0].error);
      state.quotes[sym] = j.quotes[0];
      input.value = ''; close();
      await onPick(sym);
    } catch (e) { toast(`Couldn't add ${sym}: ${e.message}`); } finally { btn.disabled = false; }
  };
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 1) return close();
    timer = setTimeout(async () => {
      const my = ++seq;
      try {
        items = await searchSymbols(q);
        if (my !== seq) return;
        box.innerHTML = items.length
          ? items.map((x) => `<button type="button" data-s="${esc(x.symbol)}"><b>${esc(x.symbol)}</b><span class="grow">${esc(x.name)}</span><span class="muted small">${esc(x.exchange || '')} · ${esc(x.type || '')}</span></button>`).join('')
          : '<div class="muted small" style="padding:10px">No matches</div>';
        box.hidden = false;
      } catch { /* ignore */ }
    }, 220);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); const exact = items.find((x) => x.symbol === input.value.trim().toUpperCase()); pick(exact?.symbol || (items.length && !SYM_RE.test(input.value.trim().toUpperCase()) ? items[0].symbol : input.value)); }
    if (e.key === 'Escape') close();
  });
  btn.onclick = () => pick(input.value);
  box.onclick = (e) => { const b = e.target.closest('[data-s]'); if (b) pick(b.dataset.s); };
  document.addEventListener('click', (e) => { if (!container.contains(e.target)) close(); });
  return { focus: () => input.focus() };
}

// ---------------------------------------------------------------- canvas helpers
export function cssVar(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }

export function drawSpark(cv, data, prev) {
  const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  cv.width = w * dpr; cv.height = h * dpr;
  const ctx = cv.getContext('2d');
  ctx.scale(dpr, dpr);
  if (!data || data.length < 2) return;
  const vals = prev != null ? [...data, prev] : data;
  const min = Math.min(...vals), max = Math.max(...vals);
  const y = (v) => h - 2 - ((v - min) / (max - min || 1)) * (h - 4), x = (i) => (i / (data.length - 1)) * w;
  const up = data[data.length - 1] >= (prev ?? data[0]);
  if (prev != null) {
    ctx.strokeStyle = cssVar('--neutral'); ctx.lineWidth = 1; ctx.setLineDash([2, 3]);
    ctx.beginPath(); ctx.moveTo(0, y(prev)); ctx.lineTo(w, y(prev)); ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.strokeStyle = cssVar(up ? '--up' : '--down'); ctx.lineWidth = 1.5; ctx.lineJoin = 'round';
  ctx.beginPath(); data.forEach((v, i) => (i ? ctx.lineTo(x(i), y(v)) : ctx.moveTo(x(i), y(v)))); ctx.stroke();
}

export function drawDonut(cv, parts) {
  const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
  cv.width = w * dpr; cv.height = h * dpr;
  const ctx = cv.getContext('2d'); ctx.scale(dpr, dpr);
  const total = parts.reduce((a, p) => a + Math.max(0, p.value), 0);
  if (!total) return;
  const r = Math.min(w, h) / 2 - 2, cx = w / 2, cy = h / 2;
  let a0 = -Math.PI / 2;
  for (const p of parts) {
    if (p.value <= 0) continue;
    const a1 = a0 + (p.value / total) * Math.PI * 2;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, r, a0, a1); ctx.closePath();
    ctx.fillStyle = p.color; ctx.fill();
    ctx.strokeStyle = cssVar('--surface'); ctx.lineWidth = 2; ctx.stroke();
    a0 = a1;
  }
  ctx.beginPath(); ctx.arc(cx, cy, r * 0.62, 0, Math.PI * 2); ctx.fillStyle = cssVar('--surface'); ctx.fill();
}
