import { cleanSymbol, authedGet, sendError, HttpError, guard } from './_yahoo.js';

// GET /api/options?symbol=NVDA[&date=<expiration epoch>]
// Options chain for one expiration (nearest by default). Free Yahoo data: delayed, end-of-trade snapshots.
const compact = (o) => ({
  k: o.strike, v: o.volume || 0, oi: o.openInterest || 0, iv: o.impliedVolatility ?? null,
  b: o.bid ?? null, a: o.ask ?? null, l: o.lastPrice ?? null, t: o.lastTradeDate ?? null,
});

export default async function handler(req, res) {
  if (guard(req, res)) return;
  try {
    const symbol = cleanSymbol(req.query.symbol);
    if (!symbol) throw new HttpError(400, 'Invalid symbol');
    const date = /^\d{9,11}$/.test(String(req.query.date || '')) ? req.query.date : null;
    const { r, j } = await authedGet((c) => `https://query1.finance.yahoo.com/v7/finance/options/${encodeURIComponent(symbol)}?crumb=${c}${date ? `&date=${date}` : ''}`);
    const result = j?.optionChain?.result?.[0];
    if (!result) throw new HttpError(r.status === 404 ? 404 : 502, j?.optionChain?.error?.description || `No options data for ${symbol}`);
    const o = result.options?.[0];
    if (!o || !result.expirationDates?.length) throw new HttpError(404, `${symbol} has no listed options`);
    const q = result.quote || {};
    res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=300');
    res.status(200).json({
      symbol,
      price: q.regularMarketPrice ?? null,
      quoteTime: q.regularMarketTime ?? null,
      expirations: result.expirationDates,
      expiration: o.expirationDate,
      calls: (o.calls || []).map(compact),
      puts: (o.puts || []).map(compact),
      source: 'Yahoo Finance options chain (free, delayed)',
      fetchedAt: Math.floor(Date.now() / 1000),
    });
  } catch (e) {
    sendError(res, e);
  }
}
