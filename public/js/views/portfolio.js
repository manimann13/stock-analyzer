import {
  $, esc, state, save, nav, PALETTE, SYM_RE, fmtPx, fmtPct, fmtMoney, clsOf, loadQuotes, getProfile, pool, toast, uid, drawDonut, allSymbols, getJSON,
} from '../core.js';
import { renderPaper, renderRisk } from './paper.js';

// Average-cost accounting. Lots are buys or sells: {id, symbol, side:'buy'|'sell', shares, price, date}
export function positions() {
  const by = {};
  const lots = [...state.portfolio.lots].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  for (const l of lots) {
    const p = (by[l.symbol] ||= { symbol: l.symbol, shares: 0, cost: 0, realized: 0, lots: [] });
    p.lots.push(l);
    if (l.side === 'sell') {
      const avg = p.shares ? p.cost / p.shares : 0;
      const qty = Math.min(l.shares, p.shares);
      p.realized += (l.price - avg) * qty;
      p.cost -= avg * qty; p.shares -= qty;
    } else { p.shares += l.shares; p.cost += l.shares * l.price; }
  }
  return Object.values(by).map((p) => {
    const q = state.quotes[p.symbol] || {};
    const price = q.price ?? null;
    const value = price != null ? p.shares * price : null;
    return {
      ...p, q, price, value, currency: q.currency || 'USD',
      avg: p.shares ? p.cost / p.shares : 0,
      pl: value != null ? value - p.cost : null,
      plPct: value != null && p.cost ? ((value - p.cost) / p.cost) * 100 : null,
      day: q.change != null ? q.change * p.shares : null,
    };
  });
}

let expanded = null;

export function renderPortfolio(el) {
  const pos = positions();
  const open = pos.filter((p) => p.shares > 1e-9);
  const usd = open.filter((p) => p.currency === 'USD');
  const other = open.filter((p) => p.currency !== 'USD');
  const cash = +state.portfolio.cash || 0;
  const value = usd.reduce((a, p) => a + (p.value || 0), 0);
  const cost = usd.reduce((a, p) => a + p.cost, 0);
  const total = value + cash;
  const day = usd.reduce((a, p) => a + (p.day || 0), 0);
  const realized = pos.filter((p) => p.currency === 'USD').reduce((a, p) => a + p.realized, 0);
  const prevValue = value - day;
  const draft = state.portDraft || {};
  state.portDraft = null;

  el.innerHTML = `
    <div class="section-head"><h2>Portfolio</h2></div>
    <div class="stats-grid">
      <div class="stat"><span>Total value</span><b class="num">${fmtMoney(total)}</b></div>
      <div class="stat"><span>Today</span><b class="num ${clsOf(day)}">${fmtMoney(day)} <small>${prevValue ? fmtPct((day / prevValue) * 100) : ''}</small></b></div>
      <div class="stat"><span>Unrealized P/L</span><b class="num ${clsOf(value - cost)}">${fmtMoney(value - cost)} <small>${cost ? fmtPct(((value - cost) / cost) * 100) : ''}</small></b></div>
      <div class="stat"><span>Realized P/L</span><b class="num ${clsOf(realized)}">${fmtMoney(realized)}</b></div>
    </div>
    ${other.length ? `<p class="note">${other.map((p) => esc(p.symbol)).join(', ')} trade in another currency and are listed below but not included in the USD totals.</p>` : ''}

    <div class="card"><h2>Add a trade</h2>
      <form class="form" id="pf">
        <label>Ticker<input name="symbol" list="port-syms" value="${esc(draft.symbol || '')}" autocapitalize="characters" autocomplete="off" required placeholder="e.g. QQQM" /><datalist id="port-syms">${allSymbols().map((s) => `<option value="${esc(s)}">`).join('')}</datalist></label>
        <label>Side<select name="side"><option value="buy">Buy</option><option value="sell">Sell</option></select></label>
        <label>Shares<input name="shares" type="number" step="any" min="0" inputmode="decimal" required /></label>
        <label>Price per share<input name="price" type="number" step="any" min="0" inputmode="decimal" placeholder="blank = current" /></label>
        <label>Date<input name="date" type="date" value="${new Date().toLocaleDateString('en-CA')}" /></label>
        <label>Cash balance<input name="cash" type="number" step="any" inputmode="decimal" value="${cash || ''}" placeholder="optional" /></label>
        <div class="full"><button class="btn" type="submit">Save trade</button> <button class="btn secondary" type="button" id="save-cash">Update cash only</button></div>
      </form>
    </div>

    <div class="card"><h2>Positions</h2>
      ${open.length || pos.length ? `<div class="pos-list">${pos.sort((a, b) => (b.value || 0) - (a.value || 0)).map((p) => posRow(p, total)).join('')}</div>` : '<div class="empty">No trades yet. Add your first one above — everything stays on this device.</div>'}
    </div>

    <div class="grid2">
      <div class="card" id="alloc"><h2>Allocation vs target</h2></div>
      <div class="card" id="lookthrough"><h2>What you really own</h2><div class="empty">Loading ETF holdings…</div></div>
    </div>
    <div class="grid2">
      <div class="card" id="risk-card"></div>
      <div class="card" id="paper-card"></div>
    </div>
    <p class="note">Values use the latest regular-session price. Targets are your own numbers; the app only shows the difference. Not financial advice.</p>`;

  renderAlloc(usd, total, cash);
  renderLookThrough(usd, cash);
  renderRisk($('#risk-card', el), pos);
  renderPaper($('#paper-card', el));

  const f = $('#pf', el);
  f.onsubmit = async (e) => {
    e.preventDefault();
    const symbol = f.symbol.value.trim().toUpperCase();
    const shares = parseFloat(f.shares.value);
    if (!SYM_RE.test(symbol)) return toast('Enter a valid ticker');
    if (!(shares > 0)) return toast('Shares must be more than 0');
    let price = parseFloat(f.price.value);
    try {
      if (!state.quotes[symbol]) {
        const j = await getJSON(`/api/quotes?symbols=${encodeURIComponent(symbol)}`);
        if (j.quotes[0]?.error) throw new Error(j.quotes[0].error);
        state.quotes[symbol] = j.quotes[0];
      }
    } catch (err) { return toast(`Couldn't find ${symbol}: ${err.message}`); }
    if (!(price > 0)) price = state.quotes[symbol]?.price;
    if (!(price > 0)) return toast('Enter a price');
    if (f.side.value === 'sell') {
      const held = positions().find((p) => p.symbol === symbol)?.shares || 0;
      if (shares > held + 1e-9) return toast(`You only hold ${held} ${symbol}`);
    }
    state.portfolio.lots.push({ id: uid(), symbol, side: f.side.value, shares, price, date: f.date.value || new Date().toLocaleDateString('en-CA') });
    if (f.cash.value !== '') state.portfolio.cash = parseFloat(f.cash.value) || 0;
    save(); toast(`${f.side.value === 'sell' ? 'Sold' : 'Bought'} ${shares} ${symbol} @ ${fmtPx(price)}`);
    renderPortfolio(el);
  };
  $('#save-cash', el).onclick = () => { state.portfolio.cash = parseFloat(f.cash.value) || 0; save(); renderPortfolio(el); };
  el.onclick = (e) => {
    if (e.target.closest('#paper-card, #risk-card')) return;
    const del = e.target.closest('[data-del-lot]');
    if (del) {
      if (!confirm('Delete this trade?')) return;
      state.portfolio.lots = state.portfolio.lots.filter((l) => l.id !== del.dataset.delLot); save(); renderPortfolio(el); return;
    }
    const go = e.target.closest('[data-chart]');
    if (go) { nav.go('chart', { symbol: go.dataset.chart }); return; }
    const row = e.target.closest('[data-expand]');
    if (row) { expanded = expanded === row.dataset.expand ? null : row.dataset.expand; renderPortfolio(el); }
  };
  el.oninput = (e) => {
    if (e.target.closest('#risk-card')) return;
    const t = e.target.closest('[data-target]');
    if (!t) return;
    const v = parseFloat(t.value);
    if (Number.isFinite(v)) state.portfolio.targets[t.dataset.target] = v; else delete state.portfolio.targets[t.dataset.target];
    save();
    clearTimeout(el._t); el._t = setTimeout(() => renderAlloc(positions().filter((p) => p.shares > 1e-9 && p.currency === 'USD'), total, cash), 400);
  };
}

function posRow(p, total) {
  const closed = p.shares <= 1e-9;
  const weight = p.value != null && total ? (p.value / total) * 100 : null;
  return `<div class="pos ${closed ? 'closed' : ''}">
    <div class="pos-main" data-expand="${esc(p.symbol)}" role="button" tabindex="0">
      <div><div class="sym">${esc(p.symbol)} <button class="link small" data-chart="${esc(p.symbol)}">chart ›</button></div>
        <div class="small muted">${closed ? 'Closed position' : `${+p.shares.toFixed(6)} sh · avg ${fmtPx(p.avg)}${weight != null ? ` · ${weight.toFixed(1)}%` : ''}`}${p.currency !== 'USD' ? ` · ${esc(p.currency)}` : ''}</div></div>
      <div class="px num">
        <div class="p">${closed ? '—' : fmtMoney(p.value, p.currency)}</div>
        <div class="small ${clsOf(closed ? p.realized : p.pl)}">${closed ? `realized ${fmtMoney(p.realized, p.currency)}` : `${fmtMoney(p.pl, p.currency)} (${fmtPct(p.plPct)})`}</div>
        ${!closed && p.day != null ? `<div class="small ${clsOf(p.day)}">today ${fmtMoney(p.day, p.currency)}</div>` : ''}
      </div>
    </div>
    ${expanded === p.symbol ? `<div class="lots">${p.lots.map((l) => `<div class="item small"><div class="grow">${esc(l.date)} · <b class="${l.side === 'sell' ? 'down' : 'up'}">${l.side === 'sell' ? 'Sell' : 'Buy'}</b> ${l.shares} @ ${fmtPx(l.price)}</div><button class="btn danger" data-del-lot="${l.id}" aria-label="Delete trade">✕</button></div>`).join('')}${p.realized ? `<div class="small muted">Realized P/L: ${fmtMoney(p.realized, p.currency)}</div>` : ''}</div>` : ''}
  </div>`;
}

function renderAlloc(usd, total, cash) {
  const el = $('#alloc');
  if (!el) return;
  const parts = usd.filter((p) => p.value > 0).sort((a, b) => b.value - a.value).map((p, i) => ({ label: p.symbol, value: p.value, color: PALETTE[i % PALETTE.length] }));
  if (cash > 0) parts.push({ label: 'Cash', value: cash, color: '#8a94a3' });
  if (!parts.length) { el.innerHTML = '<h2>Allocation vs target</h2><div class="empty">Add positions to see allocation.</div>'; return; }
  const targets = state.portfolio.targets;
  const tSum = Object.values(targets).reduce((a, b) => a + b, 0);
  el.innerHTML = `<h2>Allocation vs target</h2>
    <div class="alloc"><canvas id="donut" width="140" height="140"></canvas>
    <table class="tbl"><thead><tr><th></th><th>Now</th><th>Target %</th><th>Diff</th></tr></thead><tbody>
      ${parts.map((p) => {
        const now = (p.value / total) * 100, tgt = targets[p.label];
        const diff = tgt != null ? (tgt / 100) * total - p.value : null;
        return `<tr><td><span class="dot" style="background:${p.color}"></span>${esc(p.label)}</td><td class="num">${now.toFixed(1)}%</td>
          <td><input class="tgt" data-target="${esc(p.label)}" type="number" step="any" min="0" max="100" inputmode="decimal" value="${tgt ?? ''}" placeholder="—" /></td>
          <td class="num ${diff == null ? '' : clsOf(diff)}">${diff == null ? '' : fmtMoney(diff)}</td></tr>`;
      }).join('')}
    </tbody></table></div>
    ${tSum ? `<p class="note">Targets add up to ${tSum.toFixed(1)}%${Math.abs(tSum - 100) > 0.5 ? ' — they usually should total 100%' : ''}. Diff = how far each holding is from its target, in dollars.</p>` : '<p class="note">Set a target % per holding (e.g. QQQM 70, FAI 30) to see how far you are from it.</p>'}`;
  drawDonut($('#donut', el), parts);
}

async function renderLookThrough(usd, cash) {
  const el = $('#lookthrough');
  if (!el) return;
  if (!usd.length) { el.innerHTML = '<h2>What you really own</h2><div class="empty">Add positions first.</div>'; return; }
  await loadQuotes(false, usd.map((p) => p.symbol)).catch(() => {});
  const funds = usd.filter((p) => state.quotes[p.symbol]?.type === 'ETF');
  const profiles = {};
  await pool(funds, 3, async (p) => { profiles[p.symbol] = await getProfile(p.symbol); });
  const exp = {};
  const add = (sym, name, direct, via) => { const x = (exp[sym] ||= { sym, name, direct: 0, via: 0 }); x.direct += direct; x.via += via; if (name && !x.name) x.name = name; };
  let covered = 0, fundTotal = 0;
  for (const p of usd) {
    const prof = profiles[p.symbol];
    if (prof?.fund?.holdings?.length) {
      fundTotal += p.value;
      for (const h of prof.fund.holdings) { add(h.symbol, h.name, 0, p.value * h.weight); covered += p.value * h.weight; }
    } else add(p.symbol, state.quotes[p.symbol]?.name, p.value, 0);
  }
  const total = usd.reduce((a, p) => a + p.value, 0) + cash;
  const rows = Object.values(exp).map((x) => ({ ...x, tot: x.direct + x.via })).sort((a, b) => b.tot - a.tot).slice(0, 14);
  const max = rows[0]?.tot || 1;
  if (!$('#lookthrough')) return;
  el.innerHTML = `<h2>What you really own</h2>
    <p class="small muted" style="margin-top:0">Direct holdings plus the stocks inside your ETFs (each fund’s top 10 holdings).</p>
    <div class="bars">${rows.map((r) => `<div class="bar-row" data-chart="${esc(r.sym)}"><span class="bar-label"><b>${esc(r.sym)}</b></span>
      <span class="bar stacked"><i style="width:${(r.direct / max) * 100}%"></i><i class="via" style="width:${(r.via / max) * 100}%"></i></span>
      <span class="num small">${((r.tot / total) * 100).toFixed(1)}%</span></div>`).join('')}</div>
    <div class="legend-row small"><span><span class="dot" style="background:var(--accent)"></span>Direct</span><span><span class="dot" style="background:#f59e0b"></span>Via ETFs</span></div>
    ${fundTotal ? `<p class="note">${((covered / fundTotal) * 100).toFixed(0)}% of your ETF money is in those funds’ top-10 holdings; the rest is spread across smaller positions not shown.</p>` : ''}`;
}
