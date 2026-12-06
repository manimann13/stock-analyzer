// Shared helpers for Yahoo Finance's free endpoints (no API key needed).
// Unofficial source: data may be delayed and the endpoints can change without notice.

// group = minutes per resampled bar (Yahoo has no native 3m or 4h bars).
export const INTERVALS = {
  '1m': { interval: '1m', range: '5d' },
  '3m': { interval: '1m', range: '5d', group: 3 },
  '5m': { interval: '5m', range: '1mo' },
  '15m': { interval: '15m', range: '1mo' },
  '30m': { interval: '30m', range: '1mo' },
  '1h': { interval: '60m', range: '6mo' },
  '4h': { interval: '60m', range: '2y', group: 240 },
  '1d': { interval: '1d', range: '2y' },
  '1w': { interval: '1wk', range: '10y' },
  '1mo': { interval: '1mo', range: 'max' },
};
export const INTRADAY = new Set(['1m', '3m', '5m', '15m', '30m', '1h', '4h']);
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

// Runs an authenticated (cookie + crumb) GET; build(crumb) returns the URL. Retries once with a fresh crumb.
export async function authedGet(build) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { cookie, crumb } = await getCrumb(attempt > 0);
    const { r, j } = await getJson(build(encodeURIComponent(crumb)), { Cookie: cookie });
    if (r.status === 401 || j?.finance?.error?.code === 'Unauthorized') continue;
    return { r, j };
  }
  throw new HttpError(502, 'Data source refused the request');
}

export async function quoteSummary(symbol, modules) {
  const { r, j } = await authedGet((c) => `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=${modules.join(',')}&crumb=${c}`);
  const res = j?.quoteSummary?.result?.[0];
  if (res) return res;
  throw new HttpError(r.status === 404 ? 404 : 502, j?.quoteSummary?.error?.description || `No data for ${symbol}`);
}

// Aggregate bars into N-minute buckets aligned to the 9:30 exchange-local open.
export function resample(bars, minutes, gmtoffset = 0) {
  const out = [];
  let cur = null, key = null;
  for (const b of bars) {
    const local = b.t + gmtoffset;
    const day = Math.floor(local / 86400);
    const mins = Math.floor((local - day * 86400) / 60) - 570;
    const k = `${day}|${Math.floor(mins / minutes)}`;
    if (k !== key) {
      if (cur) out.push(cur);
      key = k; cur = { ...b };
    } else {
      cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; cur.v += b.v;
      if (cur.x && !b.x) delete cur.x;
    }
  }
  if (cur) out.push(cur);
  return out;
}

const raw = (x) => (x && typeof x === 'object' ? x.raw ?? null : x ?? null);
export { raw };

export async function search(q, quotesCount = 8, newsCount = 0) {
  const { r, j } = await getJson(`https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=${quotesCount}&newsCount=${newsCount}&enableFuzzyQuery=false`);
  if (!r.ok || !j) throw new HttpError(502, `Search failed (${r.status})`);
  return j;
}

export function sendError(res, e) {
  const status = e instanceof HttpError ? e.status : 502;
  res.status(status).json({ error: e.message || 'Unexpected error' });
}

// ---- access guard: only answer the app's own pages, with a light per-visitor rate limit ----
// Browsers mark same-site requests (Sec-Fetch-Site) and send a Referer/Origin we can compare to our own host.
// Scripts can fake these headers, so this stops casual reuse and hot-linking — it is not authentication.
const hits = new Map(); // per warm serverless instance: ip -> { n, reset }
const LIMIT = 600, WINDOW = 60e3; // requests per minute per IP (breadth + market scan together use ~200)

const hostOf = (u) => { try { return new URL(u).host; } catch { return null; } };

export function guard(req, res) {
  const h = req.headers;
  if (!h) return false; // direct in-process call (tests)
  const host = h['x-forwarded-host'] || h.host;
  const site = h['sec-fetch-site'];
  const fromUs = site === 'same-origin' || (site == null && (hostOf(h.origin) === host || hostOf(h.referer) === host));
  if (!fromUs) { res.status(403).json({ error: 'This endpoint only serves the MarketPilot app.' }); return true; }
  const ip = String(h['x-forwarded-for'] || h['x-real-ip'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  const now = Date.now();
  let e = hits.get(ip);
  if (!e || now > e.reset) { e = { n: 0, reset: now + WINDOW }; hits.set(ip, e); }
  if (++e.n > LIMIT) { res.setHeader('Retry-After', String(Math.ceil((e.reset - now) / 1000))); res.status(429).json({ error: 'Too many requests — slow down for a minute.' }); return true; }
  if (hits.size > 5000) for (const [k, v] of hits) if (now > v.reset) hits.delete(k);
  return false;
}
