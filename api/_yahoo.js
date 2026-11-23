// Shared helpers for Yahoo Finance's free endpoints (no API key needed).
// Unofficial source: data may be delayed and the endpoints can change without notice.

export const INTERVALS = {
  '1m': { interval: '1m', range: '5d' },
  '5m': { interval: '5m', range: '1mo' },
  '15m': { interval: '15m', range: '1mo' },
  '1h': { interval: '60m', range: '6mo' },
  '1d': { interval: '1d', range: '2y' },
};
export const LONG_RANGES = ['5y', '10y']; // 'max' silently returns monthly bars // allowed overrides for daily history

const UA = 'Mozilla/5.0'; // a full browser UA string gets 429'd without cookies
const SYM_RE = /^[A-Z0-9.\-^=]{1,15}$/;

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function cleanSymbol(s) {
  const x = String(s || '').trim().toUpperCase();
  return SYM_RE.test(x) ? x : null;
}

async function getJson(url, headers = {}) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json', ...headers } });
  const j = await r.json().catch(() => null);
  return { r, j };
}

export async function fetchChart(symbol, interval, range, prepost = false) {
  const qs = `interval=${interval}&range=${range}&includePrePost=${prepost}`;
  let lastErr;
  for (const host of ['query1', 'query2']) {
    try {
      const { r, j } = await getJson(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?${qs}`);
      const res = j?.chart?.result?.[0];
      if (res) return res;
      const desc = j?.chart?.error?.description;
      if (r.status === 404 || desc) throw new HttpError(404, desc || `Symbol ${symbol} not found`);
      lastErr = new HttpError(502, `Data source returned ${r.status}`);
    } catch (e) {
      if (e instanceof HttpError && e.status === 404) throw e;
      lastErr = e;
    }
  }
  throw lastErr instanceof HttpError ? lastErr : new HttpError(502, 'Data source unavailable');
}

function periods(meta, kind) {
  const tp = meta?.tradingPeriods;
  if (tp && !Array.isArray(tp) && tp[kind]) return tp[kind].flat();
  if (Array.isArray(tp) && kind === 'regular') return tp.flat();
  const cur = meta?.currentTradingPeriod?.[kind];
  return cur ? [cur] : [];
}

export function sessionOf(meta, t) {
  if (periods(meta, 'regular').some((p) => t >= p.start && t < p.end)) return 'regular';
  if (periods(meta, 'pre').some((p) => t >= p.start && t < p.end)) return 'pre';
  return 'post';
}

// bars: {t,o,h,l,c,v} plus x:1 for extended-hours bars when markSession is set.
export function toBars(res, markSession = false) {
  const ts = res.timestamp || [];
  const q = res.indicators?.quote?.[0] || {};
  const bars = [];
  for (let i = 0; i < ts.length; i++) {
    const o = q.open?.[i], h = q.high?.[i], l = q.low?.[i], c = q.close?.[i];
    if (o == null || h == null || l == null || c == null) continue;
    const b = { t: ts[i], o, h, l, c, v: q.volume?.[i] || 0 };
    if (markSession && sessionOf(res.meta, ts[i]) !== 'regular') b.x = 1;
    bars.push(b);
  }
  bars.sort((a, b) => a.t - b.t);
  return bars.filter((b, i) => i === 0 || b.t > bars[i - 1].t);
}

export function marketOpen(meta) {
  const p = meta?.currentTradingPeriod?.regular;
  if (!p) return false;
  const now = Date.now() / 1000;
  return now >= p.start && now < p.end;
}

// ---- quoteSummary needs a cookie + crumb pair -----------------------------
let crumbCache = null;
async function getCrumb(force) {
  if (!force && crumbCache && Date.now() - crumbCache.ts < 3600e3) return crumbCache;
  const r = await fetch('https://fc.yahoo.com', { headers: { 'User-Agent': UA }, redirect: 'manual' }).catch(() => null);
  const raw = r?.headers?.getSetCookie?.() || [];
  const cookie = raw.map((c) => c.split(';')[0]).join('; ');
  const cr = await fetch('https://query1.finance.yahoo.com/v1/test/getcrumb', { headers: { 'User-Agent': UA, Cookie: cookie } });
  const crumb = (await cr.text()).trim();
  if (!cr.ok || !crumb || crumb.includes('<') || crumb.includes('{')) throw new HttpError(502, 'Could not authorize with data source');
  crumbCache = { cookie, crumb, ts: Date.now() };
  return crumbCache;
}

export async function quoteSummary(symbol, modules) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { cookie, crumb } = await getCrumb(attempt > 0);
    const { r, j } = await getJson(
      `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=${modules.join(',')}&crumb=${encodeURIComponent(crumb)}`,
      { Cookie: cookie },
    );
    if (r.status === 401 || j?.finance?.error?.code === 'Unauthorized') continue;
    const res = j?.quoteSummary?.result?.[0];
    if (res) return res;
    throw new HttpError(r.status === 404 ? 404 : 502, j?.quoteSummary?.error?.description || `No profile for ${symbol}`);
  }
  throw new HttpError(502, 'Data source refused the request');
}

export async function search(q, quotesCount = 8, newsCount = 0) {
  const { r, j } = await getJson(`https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=${quotesCount}&newsCount=${newsCount}&enableFuzzyQuery=false`);
  if (!r.ok || !j) throw new HttpError(502, `Search failed (${r.status})`);
  return j;
}

export function sendError(res, e) {
  const status = e instanceof HttpError ? e.status : 502;
  res.status(status).json({ error: e.message || 'Unexpected error' });
}
