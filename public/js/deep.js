// Runs the heavier per-chart analysis once per fetched dataset and caches it on the data object.
import { computeExtra, volumeProfile, anchoredVwap, histVol, PERIODS_PER_YEAR } from './ta-extra.js';
import { marketStructure, sessionLevels, supplyDemandZones, orderBlocks, fairValueGaps, liquiditySweeps, absorption, fibExtensions } from './structure.js';

export const INTRADAY_TFS = new Set(['1m', '3m', '5m', '15m', '30m', '1h', '4h']);
export const HIGHER_TF = { '1m': '15m', '3m': '15m', '5m': '1h', '15m': '1h', '30m': '4h', '1h': '1d', '4h': '1d', '1d': '1w', '1w': '1mo', '1mo': null };

export function deepAnalyze(d, tf) {
  if (d.deep) return d.deep;
  const bars = d.bars, a = d.analysis, s = a.series;
  if (!bars || bars.length < 40 || !s?.atr) return (d.deep = { ok: false });
  const intraday = INTRADAY_TFS.has(tf);
  const ext = computeExtra(bars, s.rsi);
  const ms = marketStructure(bars, s.atr);
  const sess = intraday ? sessionLevels(bars, d.gmtoffset) : {};
  const zones = supplyDemandZones(bars, s.atr, s.volAvg);
  const obs = orderBlocks(bars, ms);
  const fvg = fairValueGaps(bars, s.atr);
  const sweeps = liquiditySweeps(bars, s.atr, s.volAvg, sess);
  const abs = absorption(bars, s.atr, s.volAvg);

  // Volume profile: today's session for intraday charts (if long enough), else the last 120 bars.
  let vpBars = bars.slice(-120);
  if (intraday) {
    const day = (b) => Math.floor((b.t + (d.gmtoffset || 0)) / 86400);
    const today = bars.filter((b) => day(b) === day(bars[bars.length - 1]));
    if (today.length >= 20) vpBars = today;
  }
  const vp = volumeProfile(vpBars);

  const lastLow = [...ms.swings].reverse().find((x) => x.type === 'L');
  const lastHigh = [...ms.swings].reverse().find((x) => x.type === 'H');
  const avwap = { low: anchoredVwap(bars, lastLow?.i), high: anchoredVwap(bars, lastHigh?.i), lowFrom: lastLow?.i, highFrom: lastHigh?.i };

  d.deep = {
    ok: true, intraday, ext, ms, sess, zones, obs, fvg, sweeps, abs, vp, avwap,
    hv: histVol(bars.map((b) => b.c), 20, PERIODS_PER_YEAR[tf] || 252),
    fibExt: fibExtensions(a.fib),
  };
  return d.deep;
}
