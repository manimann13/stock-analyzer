import { sendError, HttpError, guard } from './_yahoo.js';

// GET /api/macro → key US macro series from FRED's public CSV download (no API key needed).
// Values are the latest *published* observations; most series are monthly and revised after release.
// FRED's release *calendar* (upcoming dates) does require a free API key and is not included here.
const SERIES = {
  DGS2: { label: '2-year Treasury yield', unit: '%', freq: 'daily' },
  DGS10: { label: '10-year Treasury yield', unit: '%', freq: 'daily' },
  T10Y2Y: { label: '10y − 2y yield curve', unit: 'pts', freq: 'daily' },
  FEDFUNDS: { label: 'Fed funds rate (effective)', unit: '%', freq: 'monthly' },
  CPIAUCSL: { label: 'CPI inflation', unit: '% y/y', freq: 'monthly', yoy: true },
  PCEPILFE: { label: 'Core PCE inflation', unit: '% y/y', freq: 'monthly', yoy: true },
  PPIACO: { label: 'PPI (all commodities)', unit: '% y/y', freq: 'monthly', yoy: true },
  UNRATE: { label: 'Unemployment rate', unit: '%', freq: 'monthly' },
  PAYEMS: { label: 'Nonfarm payrolls', unit: 'k m/m', freq: 'monthly', diff: true },
  ICSA: { label: 'Initial jobless claims', unit: 'k', freq: 'weekly', scale: 1e-3 },
  UMCSENT: { label: 'Consumer sentiment (UMich)', unit: '', freq: 'monthly' },
  RSAFS: { label: 'Retail sales', unit: '% y/y', freq: 'monthly', yoy: true },
  GDPC1: { label: 'Real GDP growth', unit: '% q/q ann.', freq: 'quarterly', qoqAnn: true },
};

async function fetchSeries(id) {
  const since = new Date(Date.now() - 3 * 365 * 86400e3).toISOString().slice(0, 10);
  const url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${since}`;
  let r, lastErr;
  // FRED's edge sometimes rejects particular clients; try the runtime default, then a plain CLI-style agent.
  for (const headers of [{}, { 'User-Agent': 'curl/8.7.1', Accept: '*/*' }]) {
    try { r = await fetch(url, { headers, signal: AbortSignal.timeout(8000) }); if (r.ok) break; lastErr = `HTTP ${r.status}`; } catch (e) { lastErr = e.name === 'TimeoutError' ? 'timeout' : e.message; r = null; }
  }
  if (!r?.ok) throw new HttpError(502, `FRED ${id}: ${lastErr}`);
  const rows = (await r.text()).trim().split('\n').slice(1).map((l) => l.split(',')).filter(([, v]) => v && v !== '.' && Number.isFinite(+v)).map(([d, v]) => ({ d, v: +v }));
  if (!rows.length) throw new HttpError(502, `FRED ${id} returned no data`);
  return rows;
}

function summarize(id, rows) {
  const m = SERIES[id], n = rows.length;
  let series = rows.map((r) => r.v);
  if (m.yoy) series = rows.map((r, i) => (i >= 12 ? (r.v / rows[i - 12].v - 1) * 100 : null));
  if (m.diff) series = rows.map((r, i) => (i ? (r.v - rows[i - 1].v) : null));
  if (m.qoqAnn) series = rows.map((r, i) => (i ? ((r.v / rows[i - 1].v) ** 4 - 1) * 100 : null));
  if (m.scale) series = series.map((v) => (v == null ? null : v * m.scale));
  const pts = rows.map((r, i) => ({ d: r.d, v: series[i] })).filter((p) => p.v != null);
  const last = pts[pts.length - 1], prev = pts[pts.length - 2];
  const back = m.freq === 'daily' ? 21 : m.freq === 'weekly' ? 4 : 3;
  const ago = pts[Math.max(0, pts.length - 1 - back)];
  return { id, ...m, date: last?.d, value: last?.v, prev: prev?.v, change: last && prev ? last.v - prev.v : null, trend: last && ago ? last.v - ago.v : null, spark: pts.slice(-36).map((p) => p.v), n };
}

export default async function handler(req, res) {
  if (guard(req, res)) return;
  try {
    const out = {};
    await Promise.all(Object.keys(SERIES).map(async (id) => {
      try { out[id] = summarize(id, await fetchSeries(id)); } catch (e) { out[id] = { id, ...SERIES[id], error: e.message }; }
    }));
    if (Object.values(out).every((x) => x.error)) throw new HttpError(502, `FRED unavailable (${Object.values(out)[0].error})`);
    res.setHeader('Cache-Control', 'public, s-maxage=21600, stale-while-revalidate=86400');
    res.status(200).json({ series: out, source: 'Federal Reserve Bank of St. Louis (FRED) public data — latest published values, subject to revision', fetchedAt: Math.floor(Date.now() / 1000) });
  } catch (e) {
    sendError(res, e);
  }
}
