import { cleanSymbol, quoteSummary, raw, sendError, HttpError, guard } from './_yahoo.js';

// GET /api/research?symbol=NVDA
// Analyst ratings & price targets, extended fundamentals, insiders, institutions, short interest, earnings surprises.
// Insider/institutional data comes from SEC filings and is DELAYED (Form 4: days; 13F: up to ~45 days after quarter end).
const MODULES = [
  'price', 'assetProfile', 'financialData', 'defaultKeyStatistics', 'summaryDetail', 'recommendationTrend',
  'upgradeDowngradeHistory', 'insiderTransactions', 'netSharePurchaseActivity', 'institutionOwnership',
  'majorHoldersBreakdown', 'earningsHistory', 'calendarEvents',
];

export default async function handler(req, res) {
  if (guard(req, res)) return;
  try {
    const symbol = cleanSymbol(req.query.symbol);
    if (!symbol) throw new HttpError(400, 'Invalid symbol');
    const r = await quoteSummary(symbol, MODULES);
    const p = r.price || {}, fd = r.financialData || {}, ks = r.defaultKeyStatistics || {}, sd = r.summaryDetail || {};
    const ap = r.assetProfile || {}, mh = r.majorHoldersBreakdown || {}, ns = r.netSharePurchaseActivity || {};

    const actions = (r.upgradeDowngradeHistory?.history || []).slice(0, 60).map((h) => ({
      t: h.epochGradeDate, firm: h.firm, from: h.fromGrade || null, to: h.toGrade || null, action: h.action || null,
      ptAction: h.priceTargetAction || null, pt: h.currentPriceTarget || null, priorPt: h.priorPriceTarget || null,
    }));

    const out = {
      symbol,
      name: p.longName || p.shortName || symbol,
      type: p.quoteType,
      currency: p.currency,
      price: raw(p.regularMarketPrice),
      sector: ap.sectorDisp || ap.sector || null,
      industry: ap.industryDisp || ap.industry || null,
      analyst: {
        mean: raw(fd.targetMeanPrice), median: raw(fd.targetMedianPrice), high: raw(fd.targetHighPrice), low: raw(fd.targetLowPrice),
        count: raw(fd.numberOfAnalystOpinions), recKey: fd.recommendationKey || null, recMean: raw(fd.recommendationMean),
        trend: (r.recommendationTrend?.trend || []).map((t) => ({ period: t.period, strongBuy: t.strongBuy, buy: t.buy, hold: t.hold, sell: t.sell, strongSell: t.strongSell })),
        actions,
      },
      fundamentals: {
        marketCap: raw(p.marketCap) ?? raw(sd.marketCap), ev: raw(ks.enterpriseValue),
        revenue: raw(fd.totalRevenue), revenueGrowth: raw(fd.revenueGrowth), earningsGrowth: raw(fd.earningsGrowth),
        grossMargin: raw(fd.grossMargins), operatingMargin: raw(fd.operatingMargins), profitMargin: raw(fd.profitMargins), ebitdaMargin: raw(fd.ebitdaMargins),
        fcf: raw(fd.freeCashflow), opCashflow: raw(fd.operatingCashflow), cash: raw(fd.totalCash), debt: raw(fd.totalDebt),
        debtToEquity: raw(fd.debtToEquity), currentRatio: raw(fd.currentRatio), roe: raw(fd.returnOnEquity), roa: raw(fd.returnOnAssets),
        pe: raw(sd.trailingPE), forwardPE: raw(sd.forwardPE) ?? raw(ks.forwardPE), peg: raw(ks.pegRatio) ?? raw(ks.trailingPegRatio),
        ps: raw(sd.priceToSalesTrailing12Months), pb: raw(ks.priceToBook), evEbitda: raw(ks.enterpriseToEbitda), evRevenue: raw(ks.enterpriseToRevenue),
        eps: raw(ks.trailingEps), forwardEps: raw(ks.forwardEps), beta: raw(sd.beta) ?? raw(ks.beta),
        sharesOutstanding: raw(ks.sharesOutstanding),
      },
      short: {
        shares: raw(ks.sharesShort), priorShares: raw(ks.sharesShortPriorMonth), pctFloat: raw(ks.shortPercentOfFloat),
        daysToCover: raw(ks.shortRatio), date: raw(ks.dateShortInterest), floatShares: raw(ks.floatShares),
      },
      insiders: {
        pctHeld: raw(mh.insidersPercentHeld),
        net6m: ns.period ? { period: ns.period, buys: raw(ns.buyInfoCount), sells: raw(ns.sellInfoCount), buyShares: raw(ns.buyInfoShares), sellShares: raw(ns.sellInfoShares), net: raw(ns.netInfoShares) } : null,
        tx: (r.insiderTransactions?.transactions || []).slice(0, 25).map((t) => ({
          t: raw(t.startDate), name: t.filerName, relation: t.filerRelation, text: t.transactionText || '', shares: raw(t.shares), value: raw(t.value),
        })),
      },
      institutions: {
        pctHeld: raw(mh.institutionsPercentHeld), count: raw(mh.institutionsCount),
        holders: (r.institutionOwnership?.ownershipList || []).map((h) => ({ name: h.organization, pct: raw(h.pctHeld), shares: raw(h.position), value: raw(h.value), date: raw(h.reportDate), change: raw(h.pctChange) })),
      },
      earnings: {
        history: (r.earningsHistory?.history || []).map((h) => ({ q: h.period, date: raw(h.quarter), actual: raw(h.epsActual), estimate: raw(h.epsEstimate), surprisePct: raw(h.surprisePercent) })),
        next: (r.calendarEvents?.earnings?.earningsDate || []).map(raw).filter(Boolean),
      },
      source: 'Yahoo Finance (analyst data from brokers; insider/13F data from SEC filings — delayed)',
      fetchedAt: Math.floor(Date.now() / 1000),
    };
    res.setHeader('Cache-Control', 'public, s-maxage=1800, stale-while-revalidate=86400');
    res.status(200).json(out);
  } catch (e) {
    sendError(res, e);
  }
}
