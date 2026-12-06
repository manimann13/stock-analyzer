import { authedGet, raw, sendError, HttpError, guard } from './_yahoo.js';

// GET /api/screener?ids=day_gainers,most_actives&count=25
// Yahoo's predefined market-wide screens (US). Delayed quotes.
export const SCREENS = {
  day_gainers: 'Top gainers',
  day_losers: 'Top losers',
  most_actives: 'Most active',
  small_cap_gainers: 'Small-cap gainers',
  undervalued_growth_stocks: 'Undervalued growth',
  growth_technology_stocks: 'Growth technology',
  aggressive_small_caps: 'Aggressive small caps',
  undervalued_large_caps: 'Undervalued large caps',
  most_shorted_stocks: 'Most shorted',
};

const pick = (q) => ({
  symbol: q.symbol,
  name: q.shortName || q.longName || q.symbol,
  exchange: q.fullExchangeName || q.exchange,
  type: q.quoteType,
  price: raw(q.regularMarketPrice),
  changePct: raw(q.regularMarketChangePercent),
  volume: raw(q.regularMarketVolume),
  avgVolume: raw(q.averageDailyVolume3Month),
  marketCap: raw(q.marketCap),
  preChangePct: raw(q.preMarketChangePercent),
  postChangePct: raw(q.postMarketChangePercent),
  fiftyDayAvg: raw(q.fiftyDayAverage),
  twoHundredDayAvg: raw(q.twoHundredDayAverage),
  shortPctFloat: raw(q.shortPercentOfFloat) ?? null,
});

export default async function handler(req, res) {
  if (guard(req, res)) return;
  try {
    const ids = String(req.query.ids || 'day_gainers').split(',').filter((x) => SCREENS[x]).slice(0, 9);
    if (!ids.length) throw new HttpError(400, `ids must be from: ${Object.keys(SCREENS).join(', ')}`);
    const count = Math.min(100, Math.max(5, parseInt(req.query.count || '25', 10) || 25));
    const lists = {};
    await Promise.all(ids.map(async (id) => {
      try {
        const { j } = await authedGet((c) => `https://query1.finance.yahoo.com/v1/finance/screener/predefined/saved?scrIds=${id}&count=${count}&crumb=${c}`);
        const r = j?.finance?.result?.[0];
        lists[id] = { title: SCREENS[id], total: r?.total ?? 0, quotes: (r?.quotes || []).filter((q) => q.symbol).map(pick) };
      } catch (e) {
        lists[id] = { title: SCREENS[id], error: e.message, quotes: [] };
      }
    }));
    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
    res.status(200).json({ lists, source: 'Yahoo Finance predefined screeners (free, delayed)', fetchedAt: Math.floor(Date.now() / 1000) });
  } catch (e) {
    sendError(res, e);
  }
}
