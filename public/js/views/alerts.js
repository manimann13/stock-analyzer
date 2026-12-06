import { $, esc, state, save, TFS, TF_LABEL, allSymbols, fmtPx, fmtPct, getChart, loadQuotes, pool, notify, toast, uid, SYM_RE, getResearch, getNews, getOptions, getMarketCtx } from '../core.js';
import { deepAnalyze, HIGHER_TF } from '../deep.js';
import { proScalper } from '../scalper.js';
import { evaluate } from '../signal.js';
import { classifyHeadline } from '../news-sentiment.js';
import { optionsAnalytics } from '../options-math.js';
import { PATTERN_NAMES } from '../indicators.js';

export const ALERT_TYPES = {
  price_above: { label: 'Price rises above', value: true, tf: false, ph: 'e.g. 130' },
  price_below: { label: 'Price falls below', value: true, tf: false, ph: 'e.g. 110' },
  change_above: { label: 'Day change rises above %', value: true, tf: false, ph: 'e.g. 5' },
  change_below: { label: 'Day change falls below %', value: true, tf: false, ph: 'e.g. -5' },
  rsi_above: { label: 'RSI rises above', value: true, tf: true, ph: 'e.g. 70' },
  rsi_below: { label: 'RSI falls below', value: true, tf: true, ph: 'e.g. 30' },
  score_above: { label: 'Signal score rises above', value: true, tf: true, ph: 'e.g. 40' },
  score_below: { label: 'Signal score falls below', value: true, tf: true, ph: 'e.g. -40' },
  volume_spike: { label: 'Volume spike (× average)', value: true, tf: true, ph: 'e.g. 2.5' },
  pattern_bull: { label: 'Any new bullish pattern', value: false, tf: true },
  pattern_bear: { label: 'Any new bearish pattern', value: false, tf: true },
  pattern_named: { label: 'A specific pattern (incl. golden/death cross)', value: false, tf: true, pattern: true },
  mp_signal: { label: 'MarketPilot BUY or SELL signal', value: false, tf: true },
  scalper: { label: 'Pro Scalper BUY or SELL', value: false, tf: true },
  sweep: { label: 'Confirmed liquidity sweep', value: false, tf: true },
  absorption: { label: 'Absorption bubble (estimated)', value: false, tf: true },
  analyst: { label: 'Analyst upgrade or downgrade', value: false, tf: false },
  earnings: { label: 'Earnings within N days', value: true, tf: false, ph: 'e.g. 3' },
  news: { label: 'High-impact news headline', value: false, tf: false },
  options_unusual: { label: 'Unusual options activity', value: false, tf: false },
};

export const describeAlert = (a) => {
  const t = ALERT_TYPES[a.type] || { label: a.type };
  return `${a.symbol} · ${t.pattern ? `${a.pattern}` : t.label}${t.value ? ' ' + a.value : ''}${t.tf ? ` (${TF_LABEL[a.tf]})` : ''}`;
};

export function renderAlerts(el) {
  const perm = 'Notification' in window ? Notification.permission : 'unsupported';
  const draft = state.alertDraft || {};
  state.alertDraft = null;
  const syms = [...new Set([...(draft.symbol ? [draft.symbol] : []), ...allSymbols()])];
  el.innerHTML = `
    <div class="section-head"><h2>Alerts</h2></div>
    <div class="card">
      <h2>New alert</h2>
      <form class="form" id="af">
        <label>Ticker<input name="symbol" list="alert-syms" value="${esc(draft.symbol || syms[0] || '')}" autocapitalize="characters" autocomplete="off" required /><datalist id="alert-syms">${syms.map((s) => `<option value="${esc(s)}">`).join('')}</datalist></label>
        <label>Timeframe<select name="tf">${TFS.map((t) => `<option value="${t}" ${t === (draft.tf || state.tf) ? 'selected' : ''}>${TF_LABEL[t]}</option>`).join('')}</select></label>
        <label class="full">Condition<select name="type">${Object.entries(ALERT_TYPES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select></label>
        <label class="full">Pattern<select name="pattern">${PATTERN_NAMES.map((p) => `<option>${esc(p)}</option>`).join('')}</select></label>
        <label>Value<input name="value" type="number" step="any" inputmode="decimal" /></label>
        <label>Repeat<select name="repeat"><option value="0">Once</option><option value="1">Every time</option></select></label>
        <div class="full"><button class="btn" type="submit">Add alert</button></div>
      </form>
    </div>
    <div class="card"><h2>Your alerts (${state.alerts.length})</h2>
      ${state.alerts.map((a) => `<div class="item"><div class="grow"><div>${esc(describeAlert(a))}</div><div class="small muted">${a.active ? '● Watching' : '○ Paused'}${a.repeat ? ' · repeats' : ''}${a.lastFired ? ' · last fired ' + new Date(a.lastFired).toLocaleString() : ''}</div></div>
        <button class="btn secondary sm" data-toggle="${a.id}">${a.active ? 'Pause' : 'Resume'}</button><button class="btn danger" data-del="${a.id}" aria-label="Delete">✕</button></div>`).join('') || '<div class="empty">No alerts yet.</div>'}
    </div>
    <div class="card"><h2>Notifications</h2>
      <p class="small" style="margin-top:0">Status: <b>${perm}</b>. Alerts are checked about every 30 seconds <b>while the app is open</b>. They show an in-app banner and, if allowed, a system notification. On iPhone, system notifications need the app added to your Home Screen (Safari → Share → Add to Home Screen, iOS 16.4+).</p>
      <div class="actions">${perm === 'default' ? '<button class="btn" id="perm">Enable notifications</button>' : ''}<button class="btn secondary" id="test-n">Send test</button></div>
    </div>
    <div class="card"><h2>Triggered</h2>
      ${state.alertLog.map((l) => `<div class="item"><div class="grow"><div>${esc(l.msg)}</div><div class="small muted">${new Date(l.ts).toLocaleString()}</div></div></div>`).join('') || '<div class="empty">Nothing triggered yet.</div>'}
      ${state.alertLog.length ? '<button class="btn secondary" id="clear-log">Clear history</button>' : ''}
    </div>`;

  const f = $('#af', el);
  const sync = () => {
    const t = ALERT_TYPES[f.elements.type.value];
    f.elements.value.closest('label').style.display = t.value ? '' : 'none';
    f.elements.value.placeholder = t.ph || '';
    f.elements.tf.closest('label').style.display = t.tf ? '' : 'none';
    f.elements.pattern.closest('label').style.display = t.pattern ? '' : 'none';
  };
  f.elements.type.onchange = sync; sync();
  f.onsubmit = (ev) => {
    ev.preventDefault();
    const symbol = f.elements.symbol.value.trim().toUpperCase();
    if (!SYM_RE.test(symbol)) return toast('Enter a valid ticker');
    const type = f.elements.type.value, t = ALERT_TYPES[type];
    const value = parseFloat(f.elements.value.value);
    if (t.value && !Number.isFinite(value)) return toast('Enter a number for the value');
    state.alerts.push({ id: uid(), symbol, type, value: t.value ? value : null, tf: f.elements.tf.value, pattern: t.pattern ? f.elements.pattern.value : null, repeat: f.elements.repeat.value === '1', active: true });
    save(); renderAlerts(el); toast('Alert added'); checkAlerts(true);
  };
  el.onclick = async (e) => {
    const tg = e.target.closest('[data-toggle]'), d = e.target.closest('[data-del]');
    if (tg) { const a = state.alerts.find((x) => x.id === tg.dataset.toggle); a.active = !a.active; a.wasTrue = false; save(); renderAlerts(el); }
    if (d) { state.alerts = state.alerts.filter((x) => x.id !== d.dataset.del); save(); renderAlerts(el); }
    if (e.target.id === 'perm') { await Notification.requestPermission(); renderAlerts(el); }
    if (e.target.id === 'test-n') notify('Test alert', 'Notifications are working.');
    if (e.target.id === 'clear-log') { state.alertLog = []; save(); renderAlerts(el); }
  };
}

let lastCheck = 0;
export async function checkAlerts(force = false) {
  const active = state.alerts.filter((a) => a.active);
  if (!active.length || (!force && Date.now() - lastCheck < 28e3)) return;
  lastCheck = Date.now();
  await loadQuotes(false, active.map((a) => a.symbol)).catch(() => {});
  let changed = false;
  await pool(active, 3, async (a) => {
    const t = ALERT_TYPES[a.type];
    if (!t) return;
    const q = state.quotes[a.symbol] || {};
    const live = state.settings.extended && q.ext ? q.ext.price : q.price;
    let cond = false, key = null, detail = '';
    if (a.type.startsWith('price')) {
      if (live == null) return;
      cond = a.type === 'price_above' ? live >= a.value : live <= a.value;
      detail = `price ${fmtPx(live)}`;
    } else if (a.type.startsWith('change')) {
      if (q.changePct == null) return;
      cond = a.type === 'change_above' ? q.changePct >= a.value : q.changePct <= a.value;
      detail = `day change ${fmtPct(q.changePct)}`;
    } else if (a.type === 'analyst') {
      const r = await getResearch(a.symbol);
      const x = r.analyst.actions.find((h) => ['up', 'down', 'init'].includes(h.action));
      if (!x) return;
      key = `${x.t}|${x.firm}`; cond = Date.now() / 1000 - x.t < 7 * 86400;
      detail = `${x.firm}: ${x.action === 'up' ? 'upgrade' : x.action === 'down' ? 'downgrade' : 'initiated'} to ${x.to}${x.pt ? `, target ${fmtPx(x.pt)}` : ''}`;
    } else if (a.type === 'earnings') {
      const r = await getResearch(a.symbol);
      const next = (r.earnings.next || []).filter((t) => t > Date.now() / 1000).sort()[0];
      if (!next) return;
      key = String(next); cond = (next - Date.now() / 1000) / 86400 <= a.value;
      detail = `earnings on ${new Date(next * 1000).toLocaleDateString()}`;
    } else if (a.type === 'news') {
      const items = await getNews(a.symbol);
      const hit = items.find((n) => { const c = classifyHeadline(n); return c.impact === 'high' && c.urgency !== 'older'; });
      if (!hit) return;
      key = hit.id || hit.title; cond = true; detail = hit.title;
    } else if (a.type === 'options_unusual') {
      const oa = optionsAnalytics(await getOptions(a.symbol));
      const u = oa.unusual[0];
      if (!u) return;
      key = `${u.type}${u.k}|${new Date().toDateString()}`; cond = true; // once per contract per day
      detail = `${oa.unusual.length} unusual strikes, top ${fmtPx(u.k)} ${u.type} ${u.v.toLocaleString()} vol vs ${u.oi.toLocaleString()} OI`;
    } else {
      const d = await getChart(a.symbol, a.tf);
      const an = d.analysis, L = d.bars.length - 1;
      const deepNeeded = ['mp_signal', 'scalper', 'sweep', 'absorption'].includes(a.type);
      const deep = deepNeeded ? deepAnalyze(d, a.tf) : null;
      const scal = () => { const htf = HIGHER_TF[a.tf], hs = htf ? state.scan[a.symbol]?.[htf] : null; return proScalper(d, deep, { htfTrend: hs ? (hs.score >= 15 ? 1 : hs.score <= -15 ? -1 : 0) : 0, cfg: { rvol: state.engine.scalperRvol, minRR: state.risk.minRR }, marketOpen: d.marketOpen }); };
      switch (a.type) {
        case 'mp_signal': {
          const ev = evaluate({ d, deep, scalper: scal(), market: await getMarketCtx().catch(() => null), risk: state.risk });
          cond = ev.signal !== 'WAIT'; key = `${d.bars[L - 1]?.t}|${ev.signal}`; detail = `${ev.signal} (quality ${ev.quality}/100, technical data only)`;
          break;
        }
        case 'scalper': { const sc = scal(); cond = sc.signal !== 'WAIT'; key = `${d.bars[L - 1]?.t}|${sc.signal}`; detail = `${sc.signal} · entry ${fmtPx(sc.entry[0])}–${fmtPx(sc.entry[1])}, stop ${fmtPx(sc.stop)}, R:R 1:${sc.rr.toFixed(1)}`; break; }
        case 'sweep': { const e = deep.sweeps.filter((x) => x.status === 'confirmed' && x.i >= L - 2).pop(); cond = !!e; key = e ? `${e.t}|${e.level}` : null; detail = e ? `${e.dir === 'bull' ? 'bullish' : 'bearish'} sweep of ${e.kind} ${fmtPx(e.level)}` : ''; if (!e) return; break; }
        case 'absorption': { const e = deep.abs.events.filter((x) => x.i >= L - 2).pop(); cond = !!e; key = e ? String(e.t) : null; detail = e ? `${e.dir === 'bull' ? 'bullish' : 'bearish'} absorption at ${fmtPx(e.price)} (${e.volRatio.toFixed(1)}× vol, estimated)` : ''; if (!e) return; break; }
        case 'rsi_above': cond = an.stats.rsi >= a.value; detail = `RSI ${an.stats.rsi?.toFixed(1)}`; break;
        case 'rsi_below': cond = an.stats.rsi != null && an.stats.rsi <= a.value; detail = `RSI ${an.stats.rsi?.toFixed(1)}`; break;
        case 'score_above': cond = an.score >= a.value; detail = `score ${an.score}`; break;
        case 'score_below': cond = an.score <= a.value; detail = `score ${an.score}`; break;
        case 'volume_spike': cond = (an.stats.spike || 0) >= a.value; detail = `volume ${an.stats.spike?.toFixed(1)}× avg`; break;
        default: {
          // Patterns fire on the most recent *closed* bar (the last bar may still be forming).
          const match = (e) => (a.type === 'pattern_named' ? e.name === a.pattern : e.dir === (a.type === 'pattern_bull' ? 'bull' : 'bear'));
          const ev = an.events.filter((e) => e.i === L - 1 && match(e));
          cond = ev.length > 0; key = d.bars[L - 1]?.t;
          detail = [...new Set(ev.map((e) => e.name))].join(', ');
        }
      }
    }
    const fire = key != null ? cond && a.lastKey !== key : cond && !a.wasTrue;
    if (key != null && cond) a.lastKey = key;
    a.wasTrue = cond;
    if (fire) {
      a.lastFired = Date.now();
      if (!a.repeat) a.active = false;
      const msg = `${describeAlert(a)} — ${detail}`;
      state.alertLog.unshift({ ts: Date.now(), msg, symbol: a.symbol });
      notify(`${a.symbol} alert`, msg);
      changed = true;
    }
  });
  save();
  if (changed && state.view === 'alerts') renderAlerts($('#main'));
}
