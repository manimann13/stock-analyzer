// Draws boxes (supply/demand zones, FVGs, order blocks) and bubbles (absorption) on top of a Lightweight Chart.
// Positions use bar indexes (logical coordinates), so they stay glued to candles while panning/zooming.
import { esc } from './core.js';

export class Overlay {
  constructor(container, chart, series) {
    this.chart = chart; this.series = series; this.items = { rects: [], bubbles: [] };
    this.el = document.createElement('div');
    this.el.className = 'ov-layer';
    container.style.position = 'relative';
    container.appendChild(this.el);
    this.schedule = this.schedule.bind(this);
    chart.timeScale().subscribeVisibleLogicalRangeChange(this.schedule);
    chart.subscribeCrosshairMove(this.schedule);
    this.ro = new ResizeObserver(this.schedule);
    this.ro.observe(container);
  }

  set(items) { this.items = items; this.schedule(); }

  schedule() {
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(() => this.draw());
  }

  draw() {
    const ts = this.chart.timeScale();
    const w = ts.width();
    if (!w) return;
    const X = (i) => ts.logicalToCoordinate(i);
    const Y = (p) => this.series.priceToCoordinate(p);
    let html = '';
    for (const r of this.items.rects) {
      let x1 = X(r.i1), x2 = r.i2 == null ? w : X(r.i2);
      const y1 = Y(r.top), y2 = Y(r.bottom);
      if (x1 == null || x2 == null || y1 == null || y2 == null) continue;
      x1 = Math.max(0, x1); x2 = Math.min(w, x2);
      if (x2 <= x1) continue;
      const top = Math.min(y1, y2), h = Math.max(2, Math.abs(y2 - y1));
      html += `<div class="ov-rect ${r.cls}" style="left:${x1}px;top:${top}px;width:${x2 - x1}px;height:${h}px;opacity:${r.alpha ?? 1}" title="${esc(r.title || '')}">${r.label ? `<span>${esc(r.label)}</span>` : ''}</div>`;
    }
    for (const b of this.items.bubbles) {
      const x = X(b.i), y = Y(b.price);
      if (x == null || y == null || x < 0 || x > w) continue;
      const d = b.size;
      html += `<div class="ov-bub ${b.cls}" style="left:${x - d / 2}px;top:${y - d / 2}px;width:${d}px;height:${d}px" title="${esc(b.title || '')}"></div>`;
    }
    this.el.style.width = `${w}px`;
    this.el.innerHTML = html;
  }

  destroy() { cancelAnimationFrame(this.raf); this.ro.disconnect(); this.el.remove(); }
}
