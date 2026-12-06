import { cleanSymbol, quoteSummary, sendError, HttpError, guard } from './_yahoo.js';

// GET /api/profile?symbol=NVDA → company / fund profile, key stats, next earnings, ETF holdings
const raw = (x) => (x && typeof x === 'object' ? x.raw ?? null : x ?? null);
const ts = (x) => (raw(x) != null ? raw(x) : null);

export default async function handler(req, res) {
  if (guard(req, res)) return;
  try {
    const symbol = cleanSymbol(req.query.symbol);
    if (!symbol) throw new HttpError(400, 'Invalid symbol');
    const r = await quoteSummary(symbol, ['price', 'summaryDetail', 'assetProfile', 'summaryProfile', 'defaultKeyStatistics', 'calendarEvents', 'topHoldings', 'fundProfile']);

    const price = r.price || {}, sd = r.summaryDetail || {}, ap = r.assetProfile || r.summaryProfile || {}, ks = r.defaultKeyStatistics || {};
    const cal = r.calendarEvents || {}, th = r.topHoldings, fp = r.fundProfile;
    const isFund = ['ETF', 'MUTUALFUND'].includes(price.quoteType);

    const out = {
      symbol,
      name: price.longName || price.shortName || symbol,
      type: price.quoteType,
      currency: price.currency,
      exchange: price.exchangeName,
      sector: ap.sectorDisp || ap.sector || null,
      industry: ap.industryDisp || ap.industry || null,
      website: ap.website || null,
      employees: ap.fullTimeEmployees || null,
      country: ap.country || null,
      summary: ap.longBusinessSummary || null,
      stats: {
        marketCap: raw(price.marketCap) ?? raw(sd.marketCap),
        trailingPE: raw(sd.trailingPE),
        forwardPE: raw(sd.forwardPE) ?? raw(ks.forwardPE),
        beta: raw(sd.beta) ?? raw(ks.beta) ?? raw(ks.beta3Year),
        dividendYield: raw(sd.dividendYield) ?? raw(sd.yield) ?? raw(sd.trailingAnnualDividendYield),
        fiftyTwoWeekHigh: raw(sd.fiftyTwoWeekHigh),
        fiftyTwoWeekLow: raw(sd.fiftyTwoWeekLow),
        avgVolume: raw(sd.averageVolume),
        fiftyDayAvg: raw(sd.fiftyDayAverage),
        twoHundredDayAvg: raw(sd.twoHundredDayAverage),
        epsTrailing: raw(ks.trailingEps),
        epsForward: raw(ks.forwardEps),
        sharesShort: raw(ks.shortPercentOfFloat),
        totalAssets: raw(sd.totalAssets) ?? raw(ks.totalAssets),
        expenseRatio: raw(fp?.feesExpensesInvestment?.annualReportExpenseRatio) ?? raw(sd.expenseRatio) ?? raw(ks.annualReportExpenseRatio),
        ytdReturn: raw(ks.ytdReturn),
      },
      earnings: cal.earnings ? {
        dates: (cal.earnings.earningsDate || []).map(ts).filter(Boolean),
        callDate: (cal.earnings.earningsCallDate || []).map(ts).filter(Boolean)[0] || null,
        estimated: !!cal.earnings.isEarningsDateEstimate,
        epsAvg: raw(cal.earnings.earningsAverage),
        revenueAvg: raw(cal.earnings.revenueAverage),
      } : null,
      exDividendDate: ts(cal.exDividendDate) ?? ts(sd.exDividendDate),
      fund: isFund ? {
        category: fp?.categoryName || null,
        family: fp?.family || null,
        holdings: (th?.holdings || []).map((h) => ({ symbol: h.symbol, name: h.holdingName, weight: raw(h.holdingPercent) })),
        sectors: (th?.sectorWeightings || []).flatMap((o) => Object.entries(o).map(([k, v]) => ({ name: k, weight: raw(v) }))).filter((s) => s.weight > 0).sort((a, b) => b.weight - a.weight),
        stockPosition: raw(th?.stockPosition),
      } : null,
    };
    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    res.status(200).json(out);
  } catch (e) {
    sendError(res, e);
  }
}
