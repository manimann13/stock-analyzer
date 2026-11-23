// Thin helpers around TradingView Lightweight Charts (loaded globally from the CDN).
import { cssVar } from './core.js';

export const LWC = () => window.LightweightCharts;

export function themeColors() {
  return { bg: cssVar('--surface'), text: cssVar('--muted'), grid: cssVar('--border'), up: cssVar('--up'), down: cssVar('--down'), accent: cssVar('--accent'), fg: cssVar('--text') };
}

export function baseOpts(col, { showTime = true, logo = true, percent = false } = {}) {
  return {
    autoSize: true,
    layout: { background: { type: 'solid', color: col.bg }, textColor: col.text, fontSize: 11, attributionLogo: logo },
    grid: { vertLines: { color: col.grid }, horzLines: { color: col.grid } },
    rightPriceScale: { borderColor: col.grid, minimumWidth: 64, mode: percent ? 2 : 0 },
    timeScale: { borderColor: col.grid, timeVisible: true, secondsVisible: false, visible: showTime },
    crosshair: { mode: 0 },
    handleScroll: { vertTouchDrag: false },
  };
}

export const alpha = (hex, a2) => (hex.startsWith('#') && hex.length === 7 ? hex + a2 : hex);

// Simple multi-line chart (compare view, equity curves). series: [{name, color, data:[{time,value}], width?, dashed?}]
export function lineChart(el, series, { percentFmt = false } = {}) {
  const L = LWC();
  if (!L) { el.innerHTML = '<div class="empty">Chart library failed to load.</div>'; return null; }
  const col = themeColors();
  const chart = L.createChart(el, { ...baseOpts(col), timeScale: { ...baseOpts(col).timeScale, timeVisible: false } });
  for (const s of series) {
    const ls = chart.addLineSeries({
      color: s.color, lineWidth: s.width || 2, lineStyle: s.dashed ? 2 : 0, priceLineVisible: false, lastValueVisible: true, title: s.name,
      priceFormat: percentFmt ? { type: 'custom', formatter: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}%` } : undefined,
    });
    ls.setData(s.data);
  }
  chart.timeScale().fitContent();
  return chart;
}
