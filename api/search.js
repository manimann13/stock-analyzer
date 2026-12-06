import { search, sendError, HttpError, guard } from './_yahoo.js';

// GET /api/search?q=anthropic            → matching tickers (by symbol or company name)
// GET /api/search?q=NVDA&news=12&quotes=0 → recent headlines
export default async function handler(req, res) {
  if (guard(req, res)) return;
  try {
    const q = String(req.query.q || '').trim().slice(0, 60);
    if (!q) throw new HttpError(400, 'Provide ?q=');
    const quotesCount = Math.min(15, Math.max(0, parseInt(req.query.quotes ?? '8', 10) || 0));
    const newsCount = Math.min(25, Math.max(0, parseInt(req.query.news ?? '0', 10) || 0));
    const j = await search(q, quotesCount, newsCount);

    const quotes = (j.quotes || [])
      .filter((x) => x.symbol && x.quoteType && x.quoteType !== 'OPTION')
      .map((x) => ({
        symbol: x.symbol,
        name: x.longname || x.shortname || x.symbol,
        exchange: x.exchDisp || x.exchange,
        type: x.typeDisp || x.quoteType,
        sector: x.sectorDisp || x.sector,
      }));
    const news = (j.news || []).map((n) => ({
      id: n.uuid,
      title: n.title,
      publisher: n.publisher,
      link: n.link,
      time: n.providerPublishTime,
      thumb: n.thumbnail?.resolutions?.find((r) => r.width <= 200)?.url || n.thumbnail?.resolutions?.[0]?.url || null,
      tickers: n.relatedTickers || [],
    }));

    res.setHeader('Cache-Control', `public, s-maxage=${newsCount ? 300 : 3600}, stale-while-revalidate=600`);
    res.status(200).json({ quotes, news });
  } catch (e) {
    sendError(res, e);
  }
}
