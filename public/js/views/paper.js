// Paper trading (simulation only) + risk settings & portfolio risk checks.
import { $, esc, state, save, nav, fmtPx, fmtPct, fmtMoney, clsOf, notify, toast, getProfile, pool, uid } from '../core.js';
import { tradeMetrics } from '../backtest.js';

const pnl = (t, px) => (t.side === 'long' ? px - t.entry : t.entry - px) * t.qty;

// Called on every refresh: manages stops, targets and trailing stops of open paper trades using the latest quote.
// Free quotes are polled, so fills are approximate (a fast move between polls can skip past a level).
export function updatePaperTrades() {
  let changed = false;
  for (const t of state.paper.trades) {
    if (t.status !== 'open') continue;
    const px = state.quotes[t.symbol]?.price;
    if (px == null) continue;
    const long = t.side === 'long';
    t.last = px;
    t.best = t.best == null ? px : long ? Math.max(t.best, px) : Math.min(t.best, px);
    const hit = (lvl) => (long ? px <= lvl : px >= lvl);
    const reach = (lvl) => (long ? px >= lvl : px <= lvl);
    if (!t.tp1Hit && reach(t.tps[0])) { t.tp1Hit = true; t.stop = t.entry; changed = true; notify(`${t.symbol} paper TP1`, `Hit ${fmtPx(t.tps[0])}; stop moved to breakeven ${fmtPx(t.entry)}`); }
    if (t.tp1Hit && t.trailDist) {
      const trail = long ? t.best - t.trailDist : t.best + t.trailDist;
      if (long ? trail > t.stop : trail < t.stop) { t.stop = trail; changed = true; }
    }
    let reason = null, exit = null;
    if (hit(t.stop)) { reason = t.tp1Hit ? 'trailing stop' : 'stop-loss'; exit = t.stop; }
    else if (reach(t.tps[2])) { reason = 'TP3'; exit = t.tps[2]; }
    if (reason) {
      Object.assign(t, { status: 'closed', exit, closedAt: Date.now(), reason, pl: pnl(t, exit) });
      notify(`${t.symbol} paper trade closed`, `${reason} at ${fmtPx(exit)} · P/L ${fmtMoney(t.pl)}`);
      changed = true;
    }
  }
  if (changed) save();
  return changed;
}

export function renderPaper(el) {
  const trades = state.paper.trades, open = trades.filter((t) => t.status === 'open'), closed = trades.filter((t) => t.status === 'closed');
  const realized = closed.reduce((a, t) => a + t.pl, 0);
  const unreal = open.reduce((a, t) => a + (t.last != null ? pnl(t, t.last) : 0), 0);
  const m = tradeMetrics(closed.map((t) => ({ ...t, ret: (t.pl / (t.entry * t.qty)) * 100, entryI: 0, exitI: 0 })), [], 252);
  el.innerHTML = `<h2>Paper trading <span class="chip sm">simulation</span></h2>
    <div class="stats-grid">
      <div class="stat"><span>Equity</span><b class="num">${fmtMoney(state.paper.startCash + realized + unreal)}</b></div>
      <div class="stat"><span>Open P/L</span><b class="num ${clsOf(unreal)}">${fmtMoney(unreal)}</b></div>
      <div class="stat"><span>Realized P/L</span><b class="num ${clsOf(realized)}">${fmtMoney(realized)}</b></div>
      <div class="stat"><span>Win rate · PF</span><b class="num">${m.winRate != null ? m.winRate.toFixed(0) + '%' : '—'} · ${m.profitFactor != null && Number.isFinite(m.profitFactor) ? m.profitFactor.toFixed(2) : '—'}</b></div>
    </div>
    <form class="inline-form" id="pp-form">
      <input name="symbol" placeholder="Ticker" autocapitalize="characters" required style="width:90px" />
      <select name="side"><option value="long">Long</option><option value="short">Short</option></select>
      <input name="qty" type="number" min="1" step="1" placeholder="Qty" required style="width:70px" />
      <input name="stop" type="number" step="any" placeholder="Stop" required style="width:80px" />
      <input name="tp" type="number" step="any" placeholder="Target" required style="width:80px" />
      <button class="btn sm" type="submit">Open</button>
    </form>
    <p class="small muted">Tip: the Pro Scalper card on any chart opens a paper trade with its entry, stop and three targets filled in.</p>
    ${open.length ? `<h3>Open</h3>${open.map((t) => `<div class="item"><div class="grow"><b class="clickable" data-chart="${esc(t.symbol)}">${esc(t.symbol)}</b> ${t.side} ${t.qty} @ ${fmtPx(t.entry)}
      <div class="small muted">stop ${fmtPx(t.stop)}${t.tp1Hit ? ' (trailing)' : ''} · TP ${t.tps.map((x) => fmtPx(x)).join(' / ')} · now ${fmtPx(t.last)}</div></div>
      <b class="num ${clsOf(t.last != null ? pnl(t, t.last) : 0)}">${t.last != null ? fmtMoney(pnl(t, t.last)) : '—'}</b>
      <button class="btn secondary sm" data-close="${t.id}">Close</button></div>`).join('')}` : ''}
    ${closed.length ? `<h3>Closed</h3>${closed.slice(-15).reverse().map((t) => `<div class="item small"><div class="grow">${esc(t.symbol)} ${t.side} ${t.qty} · ${fmtPx(t.entry)} → ${fmtPx(t.exit)} <span class="muted">(${esc(t.reason)})</span></div><b class="num ${clsOf(t.pl)}">${fmtMoney(t.pl)}</b></div>`).join('')}
      <button class="btn secondary sm" id="pp-reset">Reset paper account</button>` : ''}
    <p class="note">Simulated fills use polled, delayed quotes while the app is open — no slippage or fees are modeled here. Nothing is sent to a broker.</p>`;
  $('#pp-form', el).onsubmit = (e) => {
    e.preventDefault();
    const f = e.target, sym = f.symbol.value.trim().toUpperCase(), px = state.quotes[sym]?.price;
    if (!px) return toast(`No live quote for ${sym} yet — add it to a list or open its chart first`);
    const stop = +f.stop.value, tp = +f.tp.value, long = f.side.value === 'long';
    if (long ? !(stop < px && tp > px) : !(stop > px && tp < px)) return toast('Stop must be on the losing side and target on the winning side of the price');
    const r = Math.abs(px - stop);
    state.paper.trades.push({ id: uid(), symbol: sym, side: f.side.value, qty: +f.qty.value, entry: px, stop, tps: [long ? px + r : px - r, tp, long ? tp + r : tp - r], trailDist: r, openedAt: Date.now(), status: 'open', best: null, tp1Hit: false });
    save(); renderPaper(el);
  };
  el.onclick = (e) => {
    const c = e.target.closest('[data-close]');
    if (c) {
      const t = state.paper.trades.find((x) => x.id === c.dataset.close);
      const px = state.quotes[t.symbol]?.price ?? t.last ?? t.entry;
      Object.assign(t, { status: 'closed', exit: px, closedAt: Date.now(), reason: 'manual', pl: pnl(t, px) });
      save(); renderPaper(el); return;
    }
    if (e.target.id === 'pp-reset' && confirm('Delete all paper trades?')) { state.paper.trades = []; save(); renderPaper(el); }
    const g = e.target.closest('[data-chart]');
    if (g) nav.go('chart', { symbol: g.dataset.chart });
  };
}

export async function renderRisk(el, positions) {
  const r = state.risk;
  const field = (k, label, step = 'any', suffix = '') => `<label>${label}<input data-risk="${k}" type="number" step="${step}" min="0" value="${r[k]}" />${suffix ? `<span class="small muted">${suffix}</span>` : ''}</label>`;
  el.innerHTML = `<h2>Risk manager</h2>
    <div class="form">
      ${field('account', 'Account size ($)', '100')}
      ${field('riskPct', 'Risk per trade (%)', '0.1')}
      ${field('maxDailyLossPct', 'Max daily loss (%)', '0.5')}
      ${field('maxExposurePct', 'Max exposure per position (%)', '1')}
      ${field('maxSectorPct', 'Max sector concentration (%)', '1')}
      ${field('minRR', 'Minimum reward : risk', '0.5')}
      ${field('costBps', 'Backtest costs per side (bps)', '1')}
    </div>
    <p class="small muted">Risk per trade sets Pro Scalper position sizes: shares = (account × risk %) ÷ (entry − stop). ${fmtMoney((r.account * r.riskPct) / 100)} at risk per trade right now.</p>
    <div id="risk-checks"><div class="empty">Checking portfolio…</div></div>`;
  el.oninput = (e) => {
    const i = e.target.closest('[data-risk]');
    if (!i) return;
    const v = parseFloat(i.value);
    if (Number.isFinite(v) && v >= 0) { r[i.dataset.risk] = v; save(); }
  };

  const open = positions.filter((p) => p.shares > 1e-9 && p.value != null && p.currency === 'USD');
  const total = open.reduce((a, p) => a + p.value, 0) + (+state.portfolio.cash || 0);
  const checks = [];
  if (!open.length) { $('#risk-checks', el).innerHTML = '<p class="small muted">Add positions to run portfolio risk checks.</p>'; return; }
  const day = open.reduce((a, p) => a + (p.day || 0), 0), dayPct = total ? (day / (total - day)) * 100 : 0;
  checks.push({ ok: dayPct > -r.maxDailyLossPct, text: `Today's P/L ${fmtPct(dayPct)} vs max daily loss −${r.maxDailyLossPct}%` });
  for (const p of open) if ((p.value / total) * 100 > r.maxExposurePct) checks.push({ ok: false, text: `${p.symbol} is ${((p.value / total) * 100).toFixed(0)}% of the portfolio (limit ${r.maxExposurePct}%)` });
  const sectors = {};
  await pool(open, 3, async (p) => {
    let sec = 'Unknown';
    try { const pr = await getProfile(p.symbol); sec = pr.fund ? `ETF · ${pr.fund.category || 'fund'}` : pr.sector || 'Unknown'; } catch { /* unknown */ }
    sectors[sec] = (sectors[sec] || 0) + p.value;
  });
  const secRows = Object.entries(sectors).sort((a, b) => b[1] - a[1]);
  for (const [s, v] of secRows) if (!s.startsWith('ETF') && (v / total) * 100 > r.maxSectorPct) checks.push({ ok: false, text: `${s} sector is ${((v / total) * 100).toFixed(0)}% (limit ${r.maxSectorPct}%)` });
  if (!$('#risk-checks', el)) return;
  $('#risk-checks', el).innerHTML = `<ul class="checks">${checks.map((c) => `<li class="${c.ok ? 'pass' : 'fail'}"><span>${c.ok ? '✓' : '✗'}</span>${esc(c.text)}</li>`).join('')}${checks.every((c) => c.ok) ? '<li class="pass"><span>✓</span>All position and sector limits respected</li>' : ''}</ul>
    <h3>Sector exposure</h3><div class="bars">${secRows.map(([s, v]) => `<div class="bar-row"><span class="bar-label">${esc(s)}</span><span class="bar"><i style="width:${(v / total) * 100}%"></i></span><span class="num small">${((v / total) * 100).toFixed(1)}%</span></div>`).join('')}</div>`;
}
