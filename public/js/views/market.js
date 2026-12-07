// Market overview: indices, ETFs, rates & commodities, sector rotation, breadth, mood composite, movers.
import { $, esc, state, save, nav, fmtPx, fmtPct, fmtBig, clsOf, getQuotesFor, getChart, getScreeners, getOptions, getMacro, pool, drawSpark, tickers, marketSession } from '../core.js';
import { optionsAnalytics } from '../options-math.js';
import { info } from '../help.js';

export const INDICES = [['^GSPC', 'S&P 500'], ['^IXIC', 'Nasdaq Composite'], ['^NDX', 'Nasdaq 100'], ['^DJI', 'Dow Jones'], ['^RUT', 'Russell 2000'], ['^VIX', 'VIX']];
export const ETFS = ['SPY', 'QQQ', 'DIA', 'IWM', 'VOO', 'SOXX', 'SOXQ', 'SMH'];
const MACRO = [['^TNX', '10-yr yield', '%'], ['^FVX', '5-yr yield', '%'], ['^TYX', '30-yr yield', '%'], ['^IRX', '13-wk T-bill', '%'], ['DX-Y.NYB', 'US Dollar Index', ''], ['CL=F', 'Crude oil', '$'], ['GC=F', 'Gold', '$'], ['SI=F', 'Silver', '$']];
export const SECTORS = [['XLK', 'Technology'], ['XLC', 'Communication'], ['XLY', 'Cons. discretionary'], ['XLF', 'Financials'], ['XLV', 'Health care'], ['XLI', 'Industrials'], ['XLE', 'Energy'], ['XLP', 'Cons. staples'], ['XLU', 'Utilities'], ['XLB', 'Materials'], ['XLRE', 'Real estate'], ['SMH', 'Semiconductors']];
// ~100 large US companies (S&P 100-style list) used as a breadth sample. Not the full market.
export const UNIVERSE = 'AAPL ABBV ABT ACN ADBE AIG AMD AMGN AMT AMZN AVGO AXP BA BAC BK BKNG BLK BMY BRK-B C CAT CL CMCSA COF COP COST CRM CSCO CVS CVX DE DHR DIS DUK EMR F FDX GD GE GILD GM GOOGL GS HD HON IBM INTC INTU ISRG JNJ JPM KO LIN LLY LMT LOW MA MCD MDLZ MDT MET META MMM MO MRK MS MSFT MU NEE NFLX NKE NOW NVDA ORCL PEP PFE PG PLTR PM PYPL QCOM RTX SBUX SCHW SO SPG T TGT TMO TMUS TSLA TXN UBER UNH UNP UPS USB V VZ WFC WMT XOM ANET AMAT LRCX'.split(' ');

const clamp = (x) => Math.max(0, Math.min(100, x));
let breadth = null; // cached for 30 min
let busyBreadth = false;

const tile = (sym, name, q, unit = '') => `<button class="tile" data-go="${esc(sym)}">
  <span class="small muted">${esc(name)}</span>
  <b class="num">${unit === '$' ? '$' : ''}${fmtPx(q?.price)}${unit === '%' ? '%' : ''}</b>
  <span class="small ${clsOf(q?.changePct)}">${fmtPct(q?.changePct)}</span>
  <canvas class="spark" data-spark="${esc(sym)}"></canvas></button>`;

export async function renderMarket(el) {
  const sess = marketSession();
  el.innerHTML = `
    <div class="section-head"><h2>Market</h2><span class="chip">${esc(sess.label)}</span></div>
    <div class="card"><h2>Indices</h2><div class="tiles" id="mk-idx"><div class="empty">Loading…</div></div></div>
    <div class="grid2">
      <div class="card"><h2>Market mood ${info('mood')}</h2><div id="mk-mood"><div class="empty">Calculating…</div></div></div>
      <div class="card"><h2>Rates, dollar & commodities</h2><div class="tiles small-tiles" id="mk-macro"></div><p class="note" id="mk-curve"></p></div>
    </div>
    <div class="card"><h2>Sector rotation ${info('rotation')}</h2><div id="mk-sectors"><div class="empty">Loading…</div></div></div>
    <div class="card"><h2>Breadth · 100 large caps ${info('breadth')}</h2><div id="mk-breadth"></div></div>
    <div class="card"><h2>Key ETFs</h2><div class="tiles" id="mk-etf"></div></div>
    <div class="card"><h2>Your watchlist heatmap</h2><div class="heat" id="mk-heat"></div></div>
    <div class="card"><h2>Movers</h2><div id="mk-movers"><div class="empty">Loading…</div></div></div>
    <div class="card"><h2>Macro dashboard ${info('macro')}</h2><div id="mk-macro-fred"><div class="empty">Loading FRED data…</div></div>
      <p class="note">Latest published values from FRED (St. Louis Fed); monthly data is revised after release. Upcoming release dates (economic calendar) need a free FRED API key — not connected, so no dates are shown rather than guessed. ISM PMI is licensed and unavailable.</p>
    </div>
    <p class="note">Quotes are free and delayed. Breadth uses a 100-stock large-cap sample, not every US stock.</p>`;

  el.onclick = (e) => {
    const b = e.target.closest('[data-go]');
    if (b) nav.go('chart', { symbol: b.dataset.go });
    if (e.target.id === 'mk-breadth-run') runBreadth(true);
  };

  const syms = [...INDICES.map((x) => x[0]), ...ETFS, ...MACRO.map((x) => x[0]), ...SECTORS.map((x) => x[0]), ...tickers()];
  let q = {};
  try { q = await getQuotesFor([...new Set(syms)]); } catch (e) { $('#mk-idx').innerHTML = `<div class="empty err">${esc(e.message)}</div>`; return; }
  if (state.view !== 'market') return;
  $('#mk-idx').innerHTML = INDICES.map(([s, n]) => tile(s, n, q[s])).join('');
  $('#mk-etf').innerHTML = ETFS.map((s) => tile(s, s, q[s])).join('');
  $('#mk-macro').innerHTML = MACRO.map(([s, n, u]) => tile(s, n, q[s], u)).join('');
  const tnx = q['^TNX']?.price, irx = q['^IRX']?.price;
  $('#mk-curve').innerHTML = tnx != null && irx != null ? `Yield curve (10-yr − 3-mo): <b class="${clsOf(tnx - irx)}">${(tnx - irx).toFixed(2)} pts</b>${tnx < irx ? ' — inverted (historically a recession warning, with long and variable lags)' : ''}.` : '';
  $('#mk-heat').innerHTML = tickers().map((s) => { const c = q[s]?.changePct ?? 0; const a = Math.min(1, Math.abs(c) / 5); return `<button class="heat-cell" data-go="${esc(s)}" style="background:color-mix(in srgb, ${c >= 0 ? 'var(--up)' : 'var(--down)'} ${Math.round(15 + a * 60)}%, var(--surface))"><b>${esc(s)}</b><span class="small">${fmtPct(q[s]?.changePct, 1)}</span></button>`; }).join('');
  el.querySelectorAll('[data-spark]').forEach((cv) => { const x = q[cv.dataset.spark]; drawSpark(cv, x?.spark, x?.prevClose); });

  renderSectors(q);
  renderMacroFred();
  renderMovers();
  renderBreadth();
  if (!breadth || Date.now() - breadth.ts > 1800e3) runBreadth(false);
  renderMood(q);
}

async function renderSectors(q) {
  const el = $('#mk-sectors');
  const rs = {};
  await pool(['SPY', ...SECTORS.map((x) => x[0])], 4, async (s) => {
    const d = await getChart(s, '1d');
    const b = d.bars, L = b.length - 1;
    rs[s] = { m1: (b[L].c / b[Math.max(0, L - 21)].c - 1) * 100, m3: (b[L].c / b[Math.max(0, L - 63)].c - 1) * 100 };
  });
  if (!$('#mk-sectors')) return;
  const spy = rs.SPY || { m1: 0, m3: 0 };
  const rows = SECTORS.map(([s, n]) => ({ s, n, day: q[s]?.changePct, m1: rs[s]?.m1, rel: rs[s] ? rs[s].m1 - spy.m1 : null, rel3: rs[s] ? rs[s].m3 - spy.m3 : null })).sort((a, b) => (b.rel ?? -99) - (a.rel ?? -99));
  const lead = rows.filter((r) => r.rel > 0).slice(0, 3).map((r) => r.n), lag = rows.filter((r) => r.rel < 0).slice(-3).map((r) => r.n);
  const defensive = ['XLP', 'XLU', 'XLV'], cyclical = ['XLK', 'XLY', 'XLC', 'SMH'];
  const avg = (arr) => { const v = rows.filter((r) => arr.includes(r.s) && r.rel != null).map((r) => r.rel); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; };
  const tilt = avg(cyclical) - avg(defensive);
  el.innerHTML = `<div class="heat">${rows.map((r) => { const c = r.day ?? 0; const a = Math.min(1, Math.abs(c) / 3); return `<button class="heat-cell" data-go="${r.s}" style="background:color-mix(in srgb, ${c >= 0 ? 'var(--up)' : 'var(--down)'} ${Math.round(15 + a * 60)}%, var(--surface))"><b>${esc(r.n)}</b><span class="small">${r.s} · ${fmtPct(r.day, 1)} today</span><span class="small">1M vs SPY ${fmtPct(r.rel, 1)}</span></button>`; }).join('')}</div>
    <p class="small" style="margin-bottom:0">Leading (1-month relative strength): <b class="up">${lead.join(', ') || '—'}</b>. Lagging: <b class="down">${lag.join(', ') || '—'}</b>.
    Growth/cyclical vs defensive tilt: <b class="${clsOf(tilt)}">${tilt >= 0 ? 'risk-on' : 'risk-off'} (${fmtPct(tilt, 1)})</b>.</p>`;
  state.market = { ...(state.market || {}), sectorTilt: tilt, ts: state.market?.ts || 0 };
}

async function renderMacroFred() {
  const el = $('#mk-macro-fred');
  let j;
  try { j = await getMacro(); } catch (e) { if (el) el.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  if (!$('#mk-macro-fred')) return;
  const order = ['DGS2', 'DGS10', 'T10Y2Y', 'FEDFUNDS', 'CPIAUCSL', 'PCEPILFE', 'PPIACO', 'UNRATE', 'PAYEMS', 'ICSA', 'RSAFS', 'UMCSENT', 'GDPC1'];
  // For these series a rise is bad news for risk assets (colored red when rising).
  const badUp = new Set(['CPIAUCSL', 'PCEPILFE', 'PPIACO', 'UNRATE', 'ICSA', 'DGS2', 'DGS10']);
  const fmt = (s, v) => (v == null ? '—' : s.id === 'PAYEMS' ? `${v >= 0 ? '+' : ''}${v.toFixed(0)}` : v.toFixed(s.unit === 'k' ? 0 : 2));
  el.innerHTML = `<div class="tiles small-tiles">${order.map((id) => {
    const s = j.series[id];
    if (!s || s.error) return `<div class="tile"><span class="small muted">${esc(s?.label || id)}</span><b class="muted">unavailable</b></div>`;
    const dir = s.trend == null || Math.abs(s.trend) < 1e-9 ? '' : (s.trend > 0) === badUp.has(id) ? 'down' : 'up';
    return `<div class="tile"><span class="small muted">${esc(s.label)}</span><b class="num">${fmt(s, s.value)}<small class="muted"> ${esc(s.unit)}</small></b>
      <span class="small ${dir}">${s.trend != null ? `${s.trend >= 0 ? '▲' : '▼'} ${Math.abs(s.trend).toFixed(id === 'PAYEMS' || id === 'ICSA' ? 0 : 2)} vs ${s.freq === 'daily' ? '1 mo' : s.freq === 'weekly' ? '4 wk' : '3 periods'} ago` : ''}</span>
      <span class="small muted">${esc(s.date)}</span><canvas class="spark" data-fred="${id}"></canvas></div>`;
  }).join('')}</div>`;
  el.querySelectorAll('[data-fred]').forEach((cv) => drawSpark(cv, j.series[cv.dataset.fred]?.spark, null));
  const c = j.series.T10Y2Y, cpi = j.series.CPIAUCSL, un = j.series.UNRATE;
  const notes = [];
  if (c?.value != null) notes.push(c.value < 0 ? `The 10y−2y curve is inverted (${c.value.toFixed(2)}).` : `The 10y−2y curve is positive (${c.value.toFixed(2)}).`);
  if (cpi?.trend != null) notes.push(`CPI inflation is ${cpi.value.toFixed(1)}% y/y and ${cpi.trend > 0.2 ? 'rising' : cpi.trend < -0.2 ? 'falling' : 'roughly flat'} over 3 months.`);
  if (un?.trend != null) notes.push(`Unemployment is ${un.value.toFixed(1)}% (${un.trend >= 0.3 ? 'rising — a labor-market warning' : 'stable'}).`);
  el.insertAdjacentHTML('beforeend', `<p class="small" style="margin-bottom:0">${notes.join(' ')} Higher yields and inflation tend to pressure growth/tech valuations; rising unemployment hits cyclicals first.</p>`);
}

async function renderMovers() {
  const el = $('#mk-movers');
  let j;
  try { j = await getScreeners('day_gainers,day_losers,most_actives,small_cap_gainers', 25); } catch (e) { el.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  if (!$('#mk-movers')) return;
  const all = Object.values(j.lists).flatMap((l) => l.quotes);
  const uniq = (arr) => [...new Map(arr.map((x) => [x.symbol, x])).values()];
  const pre = uniq(all.filter((x) => x.preChangePct != null)).sort((a, b) => Math.abs(b.preChangePct) - Math.abs(a.preChangePct)).slice(0, 10);
  const post = uniq(all.filter((x) => x.postChangePct != null)).sort((a, b) => Math.abs(b.postChangePct) - Math.abs(a.postChangePct)).slice(0, 10);
  const list = (rows, key = 'changePct') => `<table class="tbl"><tbody>${rows.map((x) => `<tr data-go="${esc(x.symbol)}" class="clickable"><td><b>${esc(x.symbol)}</b><br><span class="small muted">${esc(x.name).slice(0, 26)}</span></td><td class="num">${fmtPx(x.price)}</td><td class="num ${clsOf(x[key])}">${fmtPct(x[key], 1)}</td><td class="num small muted">${x.avgVolume ? `${(x.volume / x.avgVolume).toFixed(1)}× vol` : ''}</td></tr>`).join('') || '<tr><td class="muted">None</td></tr>'}</tbody></table>`;
  const tabs = { day_gainers: 'Gainers', day_losers: 'Losers', most_actives: 'Most active', small_cap_gainers: 'Small caps', pre: 'Pre-market', post: 'After hours' };
  let cur = el.dataset.tab || 'day_gainers';
  const draw = () => {
    el.innerHTML = `<div class="seg scroll" id="mv-tabs">${Object.entries(tabs).map(([k, v]) => `<button data-tab="${k}" class="${k === cur ? 'active' : ''}">${v}</button>`).join('')}</div>
      <div style="margin-top:8px">${cur === 'pre' ? list(pre, 'preChangePct') : cur === 'post' ? list(post, 'postChangePct') : list(j.lists[cur]?.quotes.slice(0, 15) || [])}</div>
      <p class="note">Yahoo predefined screens (US-listed). Pre-market / after-hours movers are taken from these lists only.</p>`;
    $('#mv-tabs', el).onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) { cur = b.dataset.tab; el.dataset.tab = cur; draw(); } };
  };
  draw();
}

function renderBreadth() {
  const el = $('#mk-breadth');
  if (!el) return;
  if (!breadth) { el.innerHTML = `<div class="empty">${busyBreadth ? 'Loading 100 daily charts…' : 'Not calculated yet.'}</div><button class="btn secondary sm" id="mk-breadth-run" ${busyBreadth ? 'disabled' : ''}>Calculate</button>`; return; }
  const b = breadth;
  const bar = (p, label) => `<div class="cp"><div class="cp-head"><span>${label}</span><b class="num">${p.toFixed(0)}%</b></div><div class="cp-bar"><i class="c" style="width:${p}%"></i><i class="p" style="width:${100 - p}%"></i></div></div>`;
  el.innerHTML = `
    ${bar((b.adv / Math.max(1, b.adv + b.dec)) * 100, `Advancing today (${b.adv} up / ${b.dec} down)`)}
    ${bar(b.above50, 'Above 50-day average')}
    ${bar(b.above200, 'Above 200-day average')}
    <dl class="kv two"><dt>New 52-week highs</dt><dd class="num up">${b.highs}</dd><dt>New 52-week lows</dt><dd class="num down">${b.lows}</dd><dt>Sample</dt><dd class="num">${b.n} stocks</dd><dt>Calculated</dt><dd class="small">${new Date(b.ts).toLocaleTimeString()}</dd></dl>
    <p class="small">${b.note}</p>
    <button class="btn secondary sm" id="mk-breadth-run" ${busyBreadth ? 'disabled' : ''}>${busyBreadth ? 'Updating…' : 'Recalculate'}</button>`;
}

async function runBreadth(force) {
  if (busyBreadth || (!force && breadth && Date.now() - breadth.ts < 1800e3)) return;
  busyBreadth = true; renderBreadth();
  let adv = 0, dec = 0, a50 = 0, a200 = 0, highs = 0, lows = 0, n = 0;
  const q = await getQuotesFor(UNIVERSE).catch(() => ({}));
  for (const s of UNIVERSE) { const c = q[s]?.changePct; if (c > 0) adv++; else if (c < 0) dec++; }
  await pool(UNIVERSE, 6, async (s) => {
    const d = await getChart(s, '1d');
    const b = d.bars, L = b.length - 1, sr = d.analysis.series;
    if (L < 200) return;
    n++;
    if (b[L].c > sr.sma50[L]) a50++;
    if (b[L].c > sr.sma200[L]) a200++;
    const yr = b.slice(-252);
    if (b[L].h >= Math.max(...yr.map((x) => x.h))) highs++;
    if (b[L].l <= Math.min(...yr.map((x) => x.l))) lows++;
  });
  const spy = (await getQuotesFor(['SPY']).catch(() => ({}))).SPY?.changePct;
  const advPct = (adv / Math.max(1, adv + dec)) * 100;
  let note = 'Participation looks broad.';
  if (spy > 0 && advPct < 45) note = 'Narrow leadership: the index is up but most large caps are down — gains are driven by a few big names.';
  else if (spy < 0 && advPct > 55) note = 'Positive divergence: the index is down but most large caps are up.';
  else if (advPct < 40) note = 'Weak participation: most stocks are falling.';
  breadth = { adv, dec, n, above50: n ? (a50 / n) * 100 : 0, above200: n ? (a200 / n) * 100 : 0, highs, lows, note, ts: Date.now() };
  busyBreadth = false;
  state.market = { ...(state.market || {}), breadth50: breadth.above50 };
  if (state.view === 'market') { renderBreadth(); renderMood(); }
}

async function renderMood(qIn) {
  const el = $('#mk-mood');
  if (!el) return;
  const comps = [];
  const [spy, tlt, vix] = await Promise.all(['SPY', 'TLT', '^VIX'].map((s) => getChart(s, '1d').catch(() => null)));
  if (vix) { const c = vix.bars.slice(-252).map((b) => b.c), now = c[c.length - 1]; const pctile = (c.filter((x) => x <= now).length / c.length) * 100; comps.push(['Volatility (VIX vs 1-yr range)', clamp(100 - pctile), `VIX ${now.toFixed(1)}`]); }
  if (spy) { const b = spy.bars, L = b.length - 1; const sma = b.slice(-125).reduce((a, x) => a + x.c, 0) / Math.min(125, b.length); const m = (b[L].c / sma - 1); comps.push(['Momentum (S&P vs 125-day avg)', clamp(((m + 0.08) / 0.16) * 100), fmtPct(m * 100, 1)]); }
  if (spy && tlt) { const r = (d) => { const b = d.bars, L = b.length - 1; return b[L].c / b[Math.max(0, L - 20)].c - 1; }; const diff = r(spy) - r(tlt); comps.push(['Stocks vs bonds (20-day)', clamp(((diff + 0.08) / 0.16) * 100), fmtPct(diff * 100, 1)]); }
  if (breadth) comps.push(['Breadth (% above 50-day)', clamp(breadth.above50), `${breadth.above50.toFixed(0)}%`]);
  try { const oa = optionsAnalytics(await getOptions('SPY')); if (oa.pcVol != null) comps.push(['SPY put/call volume', clamp(((1.4 - oa.pcVol) / 0.9) * 100), oa.pcVol.toFixed(2)]); } catch { /* optional */ }
  if (!$('#mk-mood')) return;
  if (!comps.length) { el.innerHTML = '<div class="empty">Not enough data.</div>'; return; }
  const score = comps.reduce((a, c) => a + c[1], 0) / comps.length;
  const label = score >= 75 ? 'Extreme greed' : score >= 55 ? 'Greed' : score > 45 ? 'Neutral' : score > 25 ? 'Fear' : 'Extreme fear';
  const L = spy ? spy.bars.length - 1 : -1;
  const spyAbove50 = spy ? spy.bars[L].c > spy.analysis.series.sma50[L] : null;
  state.market = { ...(state.market || {}), ts: Date.now(), composite: score, spyAbove50, vix: vix ? vix.bars[vix.bars.length - 1].c : state.market?.vix ?? null };
  const riskOn = score >= 55 && spyAbove50 && (state.market.sectorTilt ?? 0) >= 0;
  const riskOff = score <= 45 && spyAbove50 === false;
  el.innerHTML = `
    <div class="gauge"><div class="gauge-bar"><i style="left:${score}%"></i></div><div class="gauge-lbl"><b class="num">${score.toFixed(0)}</b> ${label}</div></div>
    <p class="small" style="margin:6px 0">Regime: <b class="${riskOn ? 'up' : riskOff ? 'down' : ''}">${riskOn ? 'Risk-on' : riskOff ? 'Risk-off' : 'Mixed'}</b> · S&P 500 ${spyAbove50 ? 'above' : 'below'} its 50-day average</p>
    <table class="tbl">${comps.map(([n, v, raw]) => `<tr><td class="small">${n}</td><td class="num small muted">${raw}</td><td class="num"><b>${v.toFixed(0)}</b></td></tr>`).join('')}</table>
    <p class="note">MarketPilot’s own composite (0 = fear, 100 = greed) — not CNN’s Fear & Greed Index.</p>`;
  save();
}
