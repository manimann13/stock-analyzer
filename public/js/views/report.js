// Stock-report cards: MarketPilot verdict, Pro Scalper ticket, options, analyst/insider/institutional research.
import { info } from '../help.js';
import { $, esc, state, save, fmtPx, fmtPct, fmtBig, fmtMoney, fmtDate, ago, clsOf, dirCls, dirIcon, toast, uid, copyText, TF_LABEL, isIntraday, nav } from '../core.js';

const sigCls = (s) => (s?.includes('BUY') ? 'buy' : s?.includes('SELL') ? 'sell' : 'wait');
export const sigBadge = (s, small) => `<span class="sig-badge ${sigCls(s)}${small ? ' sm' : ''}">${esc(s || 'WAIT')}</span>`;
const pctOf = (x) => (x == null ? '—' : `${(x * 100).toFixed(1)}%`);

// ---------------------------------------------------------------- verdict
export function renderVerdict(el, { tf, ev, hz, loading }) {
  if (!el) return;
  if (!ev) { el.innerHTML = '<h2>MarketPilot verdict</h2><div class="empty">Analyzing…</div>'; return; }
  const dir = ev.direction === 'bull' ? 'bullish' : ev.direction === 'bear' ? 'bearish' : 'none';
  el.innerHTML = `
    <h2>MarketPilot verdict · ${TF_LABEL[tf]} ${info('verdict')}</h2>
    <div class="verdict">
      ${sigBadge(ev.signal)}
      <div class="verdict-meta">
        <div><b class="num">${ev.quality}</b><span class="muted">/100 setup quality</span></div>
        <div class="small muted">Direction <b class="${dirCls(ev.direction)}">${dir}</b> · Confidence <b>${ev.confidence}</b> · Data coverage <b>${Math.round(ev.coverage * 100)}%</b> ${info('coverage')}${loading ? ' · <i>loading options/news/fundamentals…</i>' : ''}</div>
      </div>
    </div>
    ${ev.why ? `<p class="small muted" style="margin:6px 0 0">${esc(ev.why)}.</p>` : ''}
    <div class="cats">${ev.categories.map((c) => {
      const lean = c.bull - c.bear;
      return `<div class="cat-row${c.available ? '' : ' na'}" title="${esc(c.ev.map((e) => e.text).join('\n'))}">
        <span class="cat-label">${esc(c.label)}${c.estimated ? ' <span class="chip sm">est.</span>' : ''}</span>
        <span class="bar"><i class="${lean > 0.1 ? 'bull' : lean < -0.1 ? 'bear' : ''}" style="width:${c.available ? (c.points / c.weight) * 100 : 0}%"></i></span>
        <span class="num small">${c.available ? `${c.points.toFixed(1)}/${c.weight}` : 'n/a'}</span></div>`;
    }).join('')}</div>
    ${hz?.length ? `<h3>By trading style ${info('mtf')}</h3><div class="hz">${hz.map((h) => `<div class="hz-item"><span class="small muted">${h.name}</span><b class="${h.view.startsWith('bull') ? 'up' : h.view.startsWith('bear') ? 'down' : ''}">${esc(h.view)}</b><span class="small muted">${h.tfs.map((t) => TF_LABEL[t]).join('/')}${h.avg != null ? ` · ${h.avg > 0 ? '+' : ''}${h.avg}` : ''}</span></div>`).join('')}</div>` : ''}
    <div class="grid2 tight" style="margin-top:10px">
      <div><h3 class="up">Bull case</h3><ul class="sig">${ev.bullCase.map((e) => `<li><span class="ic up">▲</span><span>${esc(e.text)}</span></li>`).join('') || '<li class="muted">Little bullish evidence</li>'}</ul></div>
      <div><h3 class="down">Bear case</h3><ul class="sig">${ev.bearCase.map((e) => `<li><span class="ic down">▼</span><span>${esc(e.text)}</span></li>`).join('') || '<li class="muted">Little bearish evidence</li>'}</ul></div>
    </div>
    <h3>Risk manager ${info('risk')}</h3>
    <ul class="sig">${ev.vetoes.map((v) => `<li><span class="ic down">✕</span><span><b>Veto:</b> ${esc(v)}</span></li>`).join('')}${ev.warnings.map((w) => `<li><span class="ic muted">!</span><span>${esc(w)}</span></li>`).join('')}</ul>
    <details><summary>Analyst panel (${ev.agents.length} rule-based agents)</summary>
      ${ev.agents.map((a) => `<div class="agent"><b>${esc(a.name)}</b><p class="para small">${esc(a.text)}</p></div>`).join('')}
      <p class="note">These agents are deterministic rules over the data on this page. LLM-written analysis needs an API key (see More → Data sources).</p>
    </details>
    <p class="note">Quality is how much evidence lines up, not a probability of profit. Thresholds (≥70 strong, ≥50 act) are starting points — validate them in the Backtest lab. Manual approval is required for every trade.</p>`;
}

// ---------------------------------------------------------------- Pro Scalper + ticket + paper trade
export function positionSize(sc, risk = state.risk) {
  if (!sc?.risk) return null;
  const riskDollars = (risk.account * risk.riskPct) / 100;
  const byRisk = Math.floor(riskDollars / sc.risk);
  const byExposure = Math.floor((risk.account * risk.maxExposurePct) / 100 / sc.entryMid);
  const qty = Math.max(0, Math.min(byRisk, byExposure));
  return { qty, capped: byExposure < byRisk, riskDollars: qty * sc.risk, budget: riskDollars, cost: qty * sc.entryMid, reward: qty * Math.abs(sc.tps[1] - sc.entryMid), pctAccount: ((qty * sc.entryMid) / risk.account) * 100 };
}

export function ticketText(sym, tf, sc, ps) {
  const long = sc.side === 'bull';
  const exp = isIntraday(tf) ? 'end of today’s session' : '3 trading days';
  return [
    `MarketPilot order ticket — ${sym} (manual entry only)`,
    `Signal: ${sc.signal}${sc.hypothetical ? ' (hypothetical — setup not active)' : ''} · ${TF_LABEL[tf]} Pro Scalper · strength ${sc.strength}/100`,
    `Side: ${long ? 'BUY (long)' : 'SELL SHORT'} · Order type: Limit`,
    `Entry range: ${fmtPx(sc.entry[0])} – ${fmtPx(sc.entry[1])} (limit ≈ ${fmtPx(sc.entryMid)})`,
    `Quantity: ${ps.qty} shares (${state.risk.riskPct}% of ${fmtMoney(state.risk.account)} = ${fmtMoney(ps.budget)} risk budget)`,
    `Stop-loss: ${fmtPx(sc.stop)} · Max loss ≈ ${fmtMoney(ps.riskDollars)}`,
    `Targets: TP1 ${fmtPx(sc.tps[0])} · TP2 ${fmtPx(sc.tps[1])} · TP3 ${fmtPx(sc.tps[2])}`,
    `Reward to TP2 ≈ ${fmtMoney(ps.reward)} · R:R 1:${sc.rr.toFixed(1)}`,
    `Trailing stop: ${fmtPx(sc.trailDist)} (2× ATR) once TP1 is hit`,
    `Invalidation: ${sc.invalidation}`,
    `Setup expires: ${exp} · Generated ${new Date().toLocaleString()}`,
    'Not financial advice. Check the live price, spread and size in your broker before submitting.',
  ].join('\n');
}

export function renderScalper(el, { sym, tf, sc }) {
  if (!el) return;
  if (!sc?.checks?.length) { el.innerHTML = `<h2>Pro Scalper · ${TF_LABEL[tf]}</h2><div class="empty">${esc(sc?.reasons?.[0] || 'Analyzing…')}</div>`; return; }
  const ps = positionSize(sc);
  const long = sc.side === 'bull';
  el.innerHTML = `
    <h2>Pro Scalper · ${TF_LABEL[tf]} ${info('scalper')}</h2>
    <div class="verdict">${sigBadge(sc.signal)}<div class="verdict-meta"><div><b class="num">${sc.strength}</b><span class="muted">/100 strength</span></div>
      <div class="small muted">${long ? 'Long' : 'Short'} side · bullish ${sc.counts.bull}/6 vs bearish ${sc.counts.bear}/6 core checks</div></div></div>
    <ul class="checks">${sc.checks.map((c) => `<li class="${c.pass ? 'pass' : 'fail'}"><span>${c.pass ? '✓' : '✗'}</span>${esc(c.label)}${c.core ? '' : ' <i class="muted small">(bonus)</i>'}</li>`).join('')}</ul>
    ${sc.reasons.length ? `<div class="wait-box"><b>WAIT because:</b><ul>${sc.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul></div>` : ''}
    ${sc.hypothetical ? '<p class="small muted">Levels below are hypothetical — shown for planning, not an active setup.</p>' : ''}
    <dl class="kv levels-kv">
      <dt>Entry range</dt><dd class="num">${fmtPx(sc.entry[0])} – ${fmtPx(sc.entry[1])}</dd>
      <dt>Stop-loss ${info('stop')}</dt><dd class="num down">${fmtPx(sc.stop)} <span class="muted small">(${fmtPx(sc.risk)} risk/share)</span></dd>
      <dt>Take profit 1</dt><dd class="num up">${fmtPx(sc.tps[0])}</dd>
      <dt>Take profit 2</dt><dd class="num up">${fmtPx(sc.tps[1])}</dd>
      <dt>Take profit 3</dt><dd class="num up">${fmtPx(sc.tps[2])}</dd>
      <dt>Trailing stop</dt><dd class="num">${fmtPx(sc.trailDist)} <span class="muted small">(2× ATR)</span></dd>
      <dt>Risk : reward ${info('rr')}</dt><dd class="num ${sc.rr >= state.risk.minRR ? 'up' : 'down'}">1 : ${sc.rr.toFixed(2)} <span class="muted small">to TP2</span></dd>
      <dt>Invalidation</dt><dd class="small">${esc(sc.invalidation)}</dd>
      ${ps ? `<dt>Position size</dt><dd class="num">${ps.qty} sh · ${fmtMoney(ps.cost)} <span class="muted small">(${ps.pctAccount.toFixed(0)}% of account, risk ${fmtMoney(ps.riskDollars)})</span></dd>` : ''}
    </dl>
    ${ps?.capped ? `<p class="small muted">Size capped by your ${state.risk.maxExposurePct}% max exposure per position (a full ${state.risk.riskPct}% risk would need a larger position).</p>` : ''}
    <div class="actions">
      <button class="btn sm" id="sc-ticket">Copy order ticket</button>
      <button class="btn secondary sm" id="sc-paper">Paper trade</button>
      <button class="btn secondary sm" id="sc-alerts">Alerts at stop & targets</button>
    </div>
    <pre class="ticket" id="sc-ticket-text" hidden></pre>
    ${sc.notes.map((n) => `<p class="note">${esc(n)}</p>`).join('')}
    <p class="note">Account size and risk % are set in Portfolio → Risk settings. No orders are ever sent anywhere.</p>`;

  $('#sc-ticket', el).onclick = async () => {
    const text = ticketText(sym, tf, sc, ps);
    const pre = $('#sc-ticket-text', el);
    pre.textContent = text; pre.hidden = false;
    toast((await copyText(text)) ? 'Order ticket copied — paste it next to Robinhood' : 'Ticket shown below — copy it manually');
  };
  $('#sc-paper', el).onclick = () => {
    if (!ps?.qty) return toast('Position size is 0 — check Risk settings');
    if (!confirm(`Open a PAPER ${long ? 'long' : 'short'} of ${ps.qty} ${sym} at ≈${fmtPx(sc.entryMid)}?\n(Simulation only — no real order.)`)) return;
    state.paper.trades.push({ id: uid(), symbol: sym, side: long ? 'long' : 'short', qty: ps.qty, entry: state.quotes[sym]?.price ?? sc.entryMid, stop: sc.stop, tps: sc.tps, trailDist: sc.trailDist, tf, openedAt: Date.now(), status: 'open', best: null, tp1Hit: false });
    save(); toast('Paper trade opened — see Portfolio → Paper trading');
  };
  $('#sc-alerts', el).onclick = () => {
    const mk = (value, label) => ({ id: uid(), symbol: sym, type: (long ? value > sc.entryMid : value < sc.entryMid) === long ? 'price_above' : 'price_below', value: +value.toFixed(2), tf, repeat: false, active: true, note: label });
    const add = [mk(sc.stop, 'stop'), ...sc.tps.map((p, i) => mk(p, `TP${i + 1}`))].map((a) => ({ ...a, type: (a.value >= sc.entryMid) ? 'price_above' : 'price_below' }));
    state.alerts.push(...add); save();
    toast(`Added ${add.length} price alerts (stop + 3 targets)`);
  };
}

// ---------------------------------------------------------------- options
export function renderOptionsCard(el, { sym, chain, oa, hv, error, onExpiry }) {
  if (!el) return;
  if (error) { el.innerHTML = `<h2>Options</h2><div class="empty">${esc(error)}</div>`; return; }
  if (!chain) { el.innerHTML = '<h2>Options</h2><div class="empty">Loading options chain…</div>'; return; }
  const cpBar = (c, p, label) => {
    const t = c + p || 1;
    return `<div class="cp"><div class="cp-head"><span>${label}</span><span class="small muted">${fmtBig(t)} contracts</span></div>
      <div class="cp-bar"><i class="c" style="width:${(c / t) * 100}%"></i><i class="p" style="width:${(p / t) * 100}%"></i></div>
      <div class="cp-legend small"><span class="up">Calls ${((c / t) * 100).toFixed(0)}% · ${fmtBig(c)}</span><span class="down">Puts ${((p / t) * 100).toFixed(0)}% · ${fmtBig(p)}</span></div></div>`;
  };
  const S = chain.price;
  const ladder = oa.byStrike.filter((r) => Math.abs(r.k - S) <= S * 0.12);
  const maxOI = Math.max(1, ...ladder.map((r) => Math.max(r.coi, r.poi)));
  const maxG = Math.max(1, ...ladder.map((r) => Math.abs(r.gex)));
  el.innerHTML = `
    <h2>Options · ${esc(sym)} ${info('options')}</h2>
    <div class="toolbar"><label class="small muted">Expiration <select id="opt-exp">${chain.expirations.map((e) => `<option value="${e}" ${e === chain.expiration ? 'selected' : ''}>${new Date(e * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: '2-digit', timeZone: 'UTC' })}</option>`).join('')}</select></label>
      <span class="small muted">${oa.days.toFixed(1)} days · data as of ${chain.quoteTime ? new Date(chain.quoteTime * 1000).toLocaleString() : '—'} (delayed)</span></div>
    ${cpBar(oa.callVol, oa.putVol, 'Volume (this expiration)')}
    ${cpBar(oa.callOI, oa.putOI, 'Open interest (this expiration)')}
    <dl class="kv two">
      <dt>Put/call volume</dt><dd class="num">${oa.pcVol?.toFixed(2) ?? '—'}</dd>
      <dt>Put/call open interest</dt><dd class="num">${oa.pcOI?.toFixed(2) ?? '—'}</dd>
      <dt>ATM implied vol ${info('iv')}</dt><dd class="num">${pctOf(oa.atmIV)}</dd>
      <dt>Historical vol (20)</dt><dd class="num">${pctOf(hv)}</dd>
      <dt>Expected move</dt><dd class="num">±${fmtPx(oa.expectedMove)} <span class="muted small">(±${S ? ((oa.expectedMove / S) * 100).toFixed(1) : '—'}%)</span></dd>
      <dt>Max pain ${info('maxpain')}</dt><dd class="num">${fmtPx(oa.maxPain)} <span class="muted small">(${S ? fmtPct((oa.maxPain / S - 1) * 100, 1) : ''})</span></dd>
      <dt>Gamma exposure (est.) ${info('gex')}</dt><dd class="num ${oa.totalGex >= 0 ? 'up' : 'down'}">${oa.totalGex >= 0 ? '+' : '−'}$${fmtBig(Math.abs(oa.totalGex))} / 1% move</dd>
      <dt>Put − call skew</dt><dd class="num">${oa.skew != null ? `${(oa.skew * 100).toFixed(1)} vol pts` : '—'}</dd>
      <dt>IV rank / percentile</dt><dd class="small muted">needs stored IV history (database — not set up)</dd>
    </dl>
    <h3>Open interest by strike <span class="small muted">(puts left · calls right · bar under = est. gamma)</span></h3>
    <div class="ladder">${ladder.map((r) => `<div class="lad-row ${Math.abs(r.k - S) === Math.min(...ladder.map((x) => Math.abs(x.k - S))) ? 'atm' : ''}">
      <span class="lad-p"><i style="width:${(r.poi / maxOI) * 100}%"></i></span><span class="lad-k num">${fmtPx(r.k)}</span><span class="lad-c"><i style="width:${(r.coi / maxOI) * 100}%"></i></span>
      <span class="lad-g ${r.gex >= 0 ? 'pos' : 'neg'}"><i style="width:${(Math.abs(r.gex) / maxG) * 100}%"></i></span></div>`).join('')}</div>
    ${oa.unusual.length ? `<h3>Unusual activity <span class="small muted">(volume &gt; 2× open interest)</span></h3>
      <table class="tbl"><thead><tr><th>Contract</th><th>Volume</th><th>OI</th><th>IV</th><th>≈ Premium</th></tr></thead><tbody>
      ${oa.unusual.map((u) => `<tr><td class="${u.type === 'call' ? 'up' : 'down'}">${fmtPx(u.k)} ${u.type}</td><td class="num">${fmtBig(u.v)}</td><td class="num">${fmtBig(u.oi)}</td><td class="num">${pctOf(u.iv)}</td><td class="num">$${fmtBig(u.premium)}</td></tr>`).join('')}</tbody></table>` : ''}
    <p class="note">Calls are not automatically bullish and puts not bearish: options may be bought, sold or used to hedge. Gamma exposure assumes dealers are long calls and short puts (unverified). Real-time sweeps, block prints and true dealer positioning need a paid options-flow feed.</p>`;
  $('#opt-exp', el).onchange = (e) => onExpiry(e.target.value);
}

// ---------------------------------------------------------------- research (analysts, insiders, institutions, short interest)
export function renderResearchCard(el, r, price, error) {
  if (!el) return;
  if (error) { el.innerHTML = `<h2>Analysts & ownership</h2><div class="empty">${esc(error)}</div>`; return; }
  if (!r) { el.innerHTML = '<h2>Analysts & ownership</h2><div class="empty">Loading…</div>'; return; }
  const a = r.analyst, f = r.fundamentals, sh = r.short, ins = r.insiders, inst = r.institutions;
  const t = a.trend?.[0];
  const tot = t ? t.strongBuy + t.buy + t.hold + t.sell + t.strongSell : 0;
  const seg = (n, cls) => (tot ? `<i class="${cls}" style="width:${(n / tot) * 100}%" title="${n}"></i>` : '');
  const up = a.mean && price ? (a.mean / price - 1) * 100 : null;
  const rangeBar = a.low && a.high ? `<div class="range wide"><i style="left:${Math.min(100, Math.max(0, ((price - a.low) / (a.high - a.low)) * 100))}%"></i></div><div class="small muted range-lbl"><span>Low ${fmtPx(a.low)}</span><span>Mean ${fmtPx(a.mean)}</span><span>High ${fmtPx(a.high)}</span></div>` : '';
  const act = (x) => (x.action === 'up' ? '<span class="up">Upgrade</span>' : x.action === 'down' ? '<span class="down">Downgrade</span>' : x.action === 'init' ? 'Initiated' : x.action === 'reit' ? 'Reiterated' : x.action === 'main' ? 'Maintained' : esc(x.action || ''));
  const squeeze = sh.pctFloat != null && sh.pctFloat > 0.15 && (sh.daysToCover ?? 0) > 5;
  const flag = (cond, good) => (cond == null ? '' : cond ? `<span class="chip sm ${good ? 'bull' : 'bear'}">${good ? 'strong' : 'weak'}</span>` : '');
  el.innerHTML = `
    <h2>Analysts & ownership ${info('analysts')}</h2>
    ${a.count ? `<div class="grid2 tight">
      <div><h3>Consensus (${a.count} analysts)</h3>
        <div class="rec-bar">${seg(t?.strongBuy, 'sb')}${seg(t?.buy, 'b')}${seg(t?.hold, 'h')}${seg(t?.sell, 's')}${seg(t?.strongSell, 'ss')}</div>
        <div class="small muted">${t ? `Strong buy ${t.strongBuy} · Buy ${t.buy} · Hold ${t.hold} · Sell ${t.sell} · Strong sell ${t.strongSell}` : ''}</div>
        <p class="small">Rating: <b>${esc((a.recKey || '—').replace('_', ' '))}</b>${a.recMean ? ` (${a.recMean.toFixed(2)} on 1=strong buy … 5=sell)` : ''}</p></div>
      <div><h3>Price targets</h3><p class="small" style="margin:0">Mean <b class="num">${fmtPx(a.mean)}</b> · ${up != null ? `<b class="${clsOf(up)}">${fmtPct(up, 1)}</b> vs ${fmtPx(price)}` : ''}</p>${rangeBar}</div>
    </div>` : '<p class="small muted">No analyst coverage data.</p>'}
    ${a.actions.length ? `<h3>Recent rating & target changes</h3><div class="scan-wrap"><table class="tbl"><thead><tr><th>Date</th><th>Firm · change</th><th>Target</th></tr></thead><tbody>
      ${a.actions.slice(0, 12).map((x) => `<tr><td class="small nowrap">${new Date(x.t * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</td>
        <td class="small"><b>${esc(x.firm)}</b><br>${act(x)} · ${x.from && x.from !== x.to ? `${esc(x.from)} → ` : ''}${esc(x.to || '')}</td>
        <td class="num small nowrap">${x.pt ? `${x.priorPt ? `${fmtPx(x.priorPt, 0)} → ` : ''}<b class="${x.priorPt ? clsOf(x.pt - x.priorPt) : ''}">${fmtPx(x.pt, 0)}</b>` : '—'}</td></tr>`).join('')}</tbody></table></div>` : ''}
    <div class="grid2 tight">
      <div><h3>Short interest ${info('short')}</h3><dl class="kv">
        <dt>% of float short</dt><dd class="num">${pctOf(sh.pctFloat)}</dd>
        <dt>Days to cover</dt><dd class="num">${sh.daysToCover?.toFixed(1) ?? '—'}</dd>
        <dt>Shares short</dt><dd class="num">${fmtBig(sh.shares)} ${sh.priorShares ? `<span class="small ${clsOf(sh.shares - sh.priorShares)}">${fmtPct((sh.shares / sh.priorShares - 1) * 100, 1)} m/m</span>` : ''}</dd>
        <dt>Reported</dt><dd class="small muted">${sh.date ? fmtDate(sh.date) : '—'} (bi-monthly, delayed)</dd></dl>
        ${squeeze ? '<p class="small"><span class="chip sm bull">Squeeze watch</span> high short % and days to cover</p>' : ''}</div>
      <div><h3>Ownership</h3><dl class="kv">
        <dt>Institutions</dt><dd class="num">${pctOf(inst.pctHeld)} <span class="muted small">${inst.count ? `(${fmtBig(inst.count)} holders)` : ''}</span></dd>
        <dt>Insiders</dt><dd class="num">${pctOf(ins.pctHeld)}</dd>
        ${ins.net6m ? `<dt>Insider net (6 mo)</dt><dd class="num ${clsOf(ins.net6m.net)}">${fmtBig(ins.net6m.net)} sh <span class="muted small">(${ins.net6m.buys} buys / ${ins.net6m.sells} sells)</span></dd>` : ''}</dl></div>
    </div>
    ${inst.holders.length ? `<details><summary>Top institutional holders (SEC 13F — quarterly, up to ~45 days delayed)</summary><table class="tbl"><thead><tr><th>Holder</th><th>% held</th><th>Change</th><th>Reported</th></tr></thead><tbody>
      ${inst.holders.map((h) => `<tr><td>${esc(h.name)}</td><td class="num">${pctOf(h.pct)}</td><td class="num ${clsOf(h.change)}">${h.change != null ? fmtPct(h.change * 100, 1) : '—'}</td><td class="small">${h.date ? fmtDate(h.date) : '—'}</td></tr>`).join('')}</tbody></table></details>` : ''}
    ${ins.tx.length ? `<details><summary>Insider transactions (SEC Form 4 — filed within 2 business days)</summary><table class="tbl"><thead><tr><th>Date</th><th>Insider</th><th>Transaction</th><th>Shares</th></tr></thead><tbody>
      ${ins.tx.slice(0, 12).map((x) => `<tr><td class="small">${x.t ? fmtDate(x.t) : '—'}</td><td class="small">${esc(x.name)}<br><span class="muted">${esc(x.relation || '')}</span></td><td class="small">${esc(x.text || '—')}</td><td class="num small">${fmtBig(x.shares)}${x.value ? `<br><span class="muted">$${fmtBig(x.value)}</span>` : ''}</td></tr>`).join('')}</tbody></table></details>` : ''}
    ${r.earnings.history.length ? `<h3>Earnings surprises</h3><div class="hz">${r.earnings.history.map((h) => `<div class="hz-item"><span class="small muted">${esc(h.q)}</span><b class="${clsOf(h.surprisePct)}">${h.surprisePct != null ? fmtPct(h.surprisePct * 100, 1) : '—'}</b><span class="small muted">${h.actual ?? '—'} vs ${h.estimate ?? '—'}</span></div>`).join('')}</div>` : ''}
    ${r.type !== 'ETF' ? `<h3>Fundamentals & valuation</h3><dl class="kv two">
      <dt>Revenue growth</dt><dd class="num">${pctOf(f.revenueGrowth)} ${flag(f.revenueGrowth == null ? null : f.revenueGrowth > 0.15 || f.revenueGrowth < 0, f.revenueGrowth > 0.15)}</dd>
      <dt>Earnings growth</dt><dd class="num">${pctOf(f.earningsGrowth)}</dd>
      <dt>Gross / op / net margin</dt><dd class="num">${pctOf(f.grossMargin)} / ${pctOf(f.operatingMargin)} / ${pctOf(f.profitMargin)}</dd>
      <dt>Free cash flow</dt><dd class="num ${clsOf(f.fcf)}">${f.fcf != null ? '$' + fmtBig(f.fcf) : '—'}</dd>
      <dt>Cash / debt</dt><dd class="num">$${fmtBig(f.cash)} / $${fmtBig(f.debt)}</dd>
      <dt>Debt / equity</dt><dd class="num">${f.debtToEquity?.toFixed(1) ?? '—'}</dd>
      <dt>ROE / ROA</dt><dd class="num">${pctOf(f.roe)} / ${pctOf(f.roa)}</dd>
      <dt>P/E · fwd P/E · PEG</dt><dd class="num">${f.pe?.toFixed(1) ?? '—'} · ${f.forwardPE?.toFixed(1) ?? '—'} · ${f.peg?.toFixed(2) ?? '—'}</dd>
      <dt>P/S · P/B</dt><dd class="num">${f.ps?.toFixed(1) ?? '—'} · ${f.pb?.toFixed(1) ?? '—'}</dd>
      <dt>EV/EBITDA · EV/Rev</dt><dd class="num">${f.evEbitda?.toFixed(1) ?? '—'} · ${f.evRevenue?.toFixed(1) ?? '—'}</dd>
      <dt>ROIC</dt><dd class="small muted">needs financial statements (not in free summary)</dd>
    </dl>` : ''}
    <p class="note">${esc(r.source)}. Fetched ${ago(r.fetchedAt)}.</p>`;
}

export function goChart(sym, tf) { if (tf) { state.tf = tf; save(); } nav.go('chart', { symbol: sym }); }
