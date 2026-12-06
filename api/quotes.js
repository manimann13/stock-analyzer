import { cleanSymbol, fetchChart, marketOpen, sessionOf, toBars, sendError, HttpError, guard } from './_yahoo.js';

// GET /api/quotes?symbols=NVDA,MSFT
// Latest regular-session price, day change, intraday sparkline, and pre/after-hours price when trading.
export default async function handler(req, res) {
  if (guard(req, res)) return;
  try {
    const symbols = [...new Set(String(req.query.symbols || '').split(',').map(cleanSymbol).filter(Boolean))].slice(0, 60);
    if (!symbols.length) throw new HttpError(400, 'Provide ?symbols=A,B,C');

    const out = await Promise.all(symbols.map(async (symbol) => {
      try {
        const raw = await fetchChart(symbol, '5m', '1d', true);
        const m = raw.meta || {};
        const bars = toBars(raw, true);
        const price = m.regularMarketPrice;
        const prev = m.previousClose ?? m.chartPreviousClose;
        const reg = bars.filter((b) => !b.x).map((b) => b.c);
        const last = bars[bars.length - 1];
        let ext = null;
        if (last?.x && last.t > (m.regularMarketTime || 0) && price) {
          ext = { session: sessionOf(m, last.t), price: last.c, change: last.c - price, changePct: ((last.c - price) / price) * 100, time: last.t };
        }
        return {
          symbol,
          name: m.shortName || m.longName || symbol,
          type: m.instrumentType,
          currency: m.currency,
          exchange: m.fullExchangeName || m.exchangeName,
          price,
          prevClose: prev,
          change: price != null && prev ? price - prev : null,
          changePct: price != null && prev ? ((price - prev) / prev) * 100 : null,
          dayHigh: m.regularMarketDayHigh,
          dayLow: m.regularMarketDayLow,
          volume: m.regularMarketVolume,
          fiftyTwoWeekHigh: m.fiftyTwoWeekHigh,
          fiftyTwoWeekLow: m.fiftyTwoWeekLow,
          marketTime: m.regularMarketTime,
          marketOpen: marketOpen(m),
          ext,
          spark: reg.filter((_, i) => i % 2 === 0 || i === reg.length - 1),
        };
      } catch (e) {
        return { symbol, error: e.message };
      }
    }));

    res.setHeader('Cache-Control', 'public, s-maxage=15, stale-while-revalidate=60');
    res.status(200).json({ source: 'Yahoo Finance (free, unofficial — may be delayed)', fetchedAt: Math.floor(Date.now() / 1000), quotes: out });
  } catch (e) {
    sendError(res, e);
  }
}
