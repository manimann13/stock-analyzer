import { $, esc, state, save, nav, TFS, TF_LABEL, tickers, currentList, scoreChip, dirCls, dirIcon, getChart, pool } from '../core.js';

let sortBy = null; // tf key or 'avg'
let filter = 'all';
let renderTs = 0;

const avgOf = (s) => {
  const row = state.scan[s] || {};
  const sc = TFS.map((t) => (row[t]?.label !== 'Not enough data' ? row[t]?.score : null)).filter((x) => x != null);
  return sc.length ? Math.round(sc.reduce((a, b) => a + b, 0) / sc.length) : null;
};

export function renderScan(el) {
  const syms = tickers();
  const last = Math.max(0, ...syms.flatMap((s) => TFS.map((t) => state.scan[s]?.[t]?.ts || 0)));
  let rows = [...syms];
  if (filter === 'bull') rows = rows.filter((s) => (avgOf(s) ?? 0) >= 15);
  if (filter === 'bear') rows = rows.filter((s) => (avgOf(s) ?? 0) <= -15);
  if (filter === 'aligned') rows = rows.filter((s) => { const sc = TFS.map((t) => state.scan[s]?.[t]?.score).filter((x) => x != null); return sc.length >= 4 && (sc.every((x) => x >= 15) || sc.every((x) => x <= -15)); });
  if (sortBy) rows.sort((a, b) => ((sortBy === 'avg' ? avgOf(b) : state.scan[b]?.[sortBy]?.score) ?? -999) - ((sortBy === 'avg' ? avgOf(a) : state.scan[a]?.[sortBy]?.score) ?? -999));

  const fresh = [];
  for (const s of syms) for (const t of TFS) for (const e of state.scan[s]?.[t]?.recent || []) if (e.dir !== 'neutral') fresh.push({ s, t, e });
  fresh.sort((a, b) => b.e.t - a.e.t);

  el.innerHTML = `
    <div class="section-head"><h2>Scanner</h2><button class="btn" id="scan-btn" ${state.scanning ? 'disabled' : ''}>${state.scanning ? 'Scanning…' : 'Scan now'}</button></div>
    <p class="note" style="margin-top:0">${esc(currentList().name)} · ${syms.length} tickers × ${TFS.length} timeframes · ${last ? `last scan ${new Date(last).toLocaleTimeString()}` : 'not scanned yet'}. Tap a header to sort, a score to open the chart.</p>
    <div class="seg" id="scan-filter" style="margin-bottom:10px">
      ${[['all', 'All'], ['bull', 'Bullish'], ['bear', 'Bearish'], ['aligned', 'Aligned']].map(([k, v]) => `<button data-f="${k}" class="${filter === k ? 'active' : ''}">${v}</button>`).join('')}
    </div>
    <div class="scan-wrap"><table class="scan">
      <thead><tr><th>Ticker</th>${TFS.map((t) => `<th data-sort="${t}" class="${sortBy === t ? 'sorted' : ''}">${TF_LABEL[t]}</th>`).join('')}<th data-sort="avg" class="${sortBy === 'avg' ? 'sorted' : ''}">Avg</th></tr></thead>
      <tbody>${rows.map((s) => {
        const row = state.scan[s] || {}, avg = avgOf(s);
        return `<tr><td><button data-sym="${esc(s)}" data-tf="${state.tf}" class="sym-btn">${esc(s)}</button></td>${TFS.map((t) => `<td><button data-sym="${esc(s)}" data-tf="${t}">${state.errors[`${s}|${t}`] ? '<span class="chip" title="Data error">!</span>' : scoreChip(row[t])}</button></td>`).join('')}
          <td>${avg == null ? '<span class="chip">·</span>' : scoreChip({ score: avg, label: 'Average' })}</td></tr>`;
      }).join('') || `<tr><td colspan="7" class="empty">No tickers match this filter.</td></tr>`}</tbody>
    </table></div>
    <div class="card" style="margin-top:12px"><h2>Fresh patterns (latest closed bar)</h2>
      <ul class="sig">${fresh.slice(0, 50).map(({ s, t, e }) => `<li class="clickable" data-sym="${esc(s)}" data-tf="${t}"><span class="ic ${dirCls(e.dir)}">${dirIcon(e.dir)}</span><span><b>${esc(s)}</b> ${TF_LABEL[t]} · ${esc(e.name)}</span><span class="w">${new Date(e.t * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span></li>`).join('') || '<li class="muted">Nothing fresh — run a scan.</li>'}</ul>
    </div>`;

  $('#scan-btn', el).onclick = () => runScan(true);
  $('#scan-filter', el).onclick = (e) => { const b = e.target.closest('[data-f]'); if (b) { filter = b.dataset.f; renderScan(el); } };
  el.onclick = (e) => {
    const h = e.target.closest('th[data-sort]');
    if (h) { sortBy = sortBy === h.dataset.sort ? null : h.dataset.sort; renderScan(el); return; }
    const b = e.target.closest('[data-sym]');
    if (b) { state.tf = b.dataset.tf; save(); nav.go('chart', { symbol: b.dataset.sym }); }
  };
}

export async function runScan(force = false) {
  if (state.scanning) return;
  state.scanning = true;
  const draw = () => { if (state.view === 'scan') renderScan($('#main')); };
  draw();
  const jobs = tickers().flatMap((s) => TFS.map((t) => [s, t]));
  await pool(jobs, 4, async ([s, t]) => {
    await getChart(s, t, { force: force && t === '1m' });
    if (Date.now() - renderTs > 400) { renderTs = Date.now(); draw(); }
  });
  state.scanning = false;
  draw();
}

export function scanIsStale() {
  return tickers().some((s) => !state.scan[s]?.['1d'] || Date.now() - state.scan[s]['1d'].ts > 120e3);
}
