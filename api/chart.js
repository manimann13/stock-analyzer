import { INTERVALS, LONG_RANGES, cleanSymbol, fetchChart, toBars, marketOpen, sendError, HttpError } from './_yahoo.js';

// GET /api/chart?symbol=NVDA&interval=5m[&prepost=1][&range=max]
//   prepost=1  include pre-market / after-hours bars (intraday only; flagged with x:1)
//   range      daily only: 5y | 10y (for long backtests)
export default async function handler(req, res) {
  try {
    const symbol = cleanSymbol(req.query.symbol);
    const tf = INTERVALS[req.query.interval] ? req.query.interval : null;
    if (!symbol) throw new HttpError(400, 'Invalid symbol');
    if (!tf) throw new HttpError(400, `interval must be one of ${Object.keys(INTERVALS).join(', ')}`);

    const prepost = tf !== '1d' && req.query.prepost === '1';
    let { interval, range } = INTERVALS[tf];
    if (tf === '1d' && LONG_RANGES.includes(req.query.range)) range = req.query.range;

    const raw = await fetchChart(symbol, interval, range, prepost);
    const meta = raw.meta || {};
    const bars = toBars(raw, prepost);

    res.setHeader('Cache-Control', `public, s-maxage=${tf === '1m' ? 15 : tf === '1d' ? 120 : 30}, stale-while-revalidate=60`);
    res.status(200).json({
      symbol,
      name: meta.shortName || meta.longName || symbol,
      tf,
      range,
      prepost,
      type: meta.instrumentType,
      currency: meta.currency,
      exchange: meta.fullExchangeName || meta.exchangeName,
      timezone: meta.exchangeTimezoneName,
      gmtoffset: meta.gmtoffset || 0,
      price: meta.regularMarketPrice,
      marketTime: meta.regularMarketTime,
      marketOpen: marketOpen(meta),
      fiftyTwoWeekHigh: meta.fiftyTwoWeekHigh,
      fiftyTwoWeekLow: meta.fiftyTwoWeekLow,
      source: 'Yahoo Finance (free, unofficial — may be delayed)',
      fetchedAt: Math.floor(Date.now() / 1000),
      bars,
    });
  } catch (e) {
    sendError(res, e);
  }
}
