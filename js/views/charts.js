/* SPDX-License-Identifier: Unlicense
 * Chart-Gruppe auf Basis von uPlot: synchronisierte Zeitachse für alle Charts,
 * Fadenkreuz mit gemeinsamem Tooltip, Drag-Zoom, Mausrad-Zoom, Pan (Umschalt+Ziehen,
 * Umschalt+Mausrad, Pfeiltasten) und ein Ereignis-Overlay auf den Kurven.
 * x-Werte sind Sekunden der Gerätewanduhr (als UTC dargestellt, siehe util.js).
 */
(function (g) {
  'use strict';
  const RM = g.RM;
  const U = RM.util;
  const MIN_SPAN = 10;   // s

  function color(v) { return v && v.startsWith('--') ? U.cssVar(v) : v; }
  function alpha(hex, a) {
    const m = /^#([0-9a-f]{6})$/i.exec(hex);
    if (!m) return hex;
    const n = parseInt(m[1], 16);
    return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
  }
  function timeFmt(span) {
    return v => U.fmtTime(v * 1000, span < 600);
  }

  class ChartGroup {
    constructor({ key, host, tooltip, onRange }) {
      this.key = key;
      this.host = host;
      this.tooltip = tooltip;
      this.onRange = onRange || (() => {});
      this.charts = [];
      this.full = [0, 1];
      this.range = [0, 1];
      this.events = [];
      this.hiddenEvents = new Set();
      this.overlay = true;
      this.hovered = null;
      this._raf = 0;
      this._ro = new ResizeObserver(() => this.resize());
      this._ro.observe(host);
    }

    setFull(min, max) { this.full = [min, max]; this.range = [min, max]; }

    add(def) {
      const card = U.el('section', { class: 'chart-card', tabindex: '0', 'aria-label': `${def.title}. ${def.summary || ''} Tastatur: Pfeiltasten verschieben, Plus/Minus zoomen, Pos1 zeigt die ganze Nacht.` });
      card.append(U.el('h3', {}, def.title, def.unit ? U.el('span', { class: 'unit' }, def.unit) : null));
      const plot = U.el('div');
      card.append(plot);
      this.host.append(card);
      const chart = { def, card, plot, u: null };
      this.charts.push(chart);
      this._create(chart);
      card.addEventListener('keydown', e => this._key(e));
      return chart;
    }

    _width() { return Math.max(300, this.host.clientWidth - 24); }

    _create(chart) {
      const { def } = chart;
      const muted = U.cssVar('--muted'), grid = U.cssVar('--grid'), axis = U.cssVar('--axis');
      const series = [{ label: RM.i18n.t('Zeit'), value: (u, v) => (v == null ? '–' : U.fmtTime(v * 1000)) }];
      for (const s of def.series || []) {
        series.push({
          label: s.name, stroke: color(s.color), width: s.width ?? 1.5, dash: s.dash,
          spanGaps: false, points: { show: false },
          value: (u, v) => (v == null ? '–' : U.fmtNum(v, s.dec ?? 1)),
        });
      }
      const self = this;
      const opts = {
        width: this._width(), height: def.height || 120,
        tzDate: ts => uPlot.tzDate(new Date(ts * 1e3), 'UTC'),
        scales: {
          x: { time: true, range: (u, mn, mx) => [mn, mx] },
          y: def.yRange ? { range: () => def.yRange } : { range: (u, mn, mx) => autoRange(mn, mx, def.yMin0 !== false) },
        },
        series,
        axes: [
          { stroke: muted, grid: { stroke: grid, width: 1 }, ticks: { stroke: axis, width: 1 },
            values: (u, splits) => splits.map(timeFmt((u.scales.x.max - u.scales.x.min))), space: 70 },
          { stroke: muted, grid: { stroke: grid, width: 1 }, ticks: { stroke: axis, width: 1 }, size: 52, space: 22,
            values: def.yValues || ((u, splits) => splits.map(v => U.fmtNum(v, Math.abs(v) < 10 && v % 1 ? 1 : 0))),
            ...(def.ySplits ? { splits: def.ySplits, grid: { show: false } } : {}) },
        ],
        cursor: {
          sync: { key: this.key, setSeries: false },
          drag: { x: true, y: false, setScale: false },
          points: { show: def.kind !== 'events' },
        },
        legend: { show: (def.series || []).length > 0 && def.kind !== 'events', live: true },
        hooks: {
          setSelect: [u => {
            if (u.select.width > 4) {
              const a = u.posToVal(u.select.left, 'x'), b = u.posToVal(u.select.left + u.select.width, 'x');
              self.setRange(a, b);
            }
            u.setSelect({ left: 0, top: 0, width: 0, height: 0 }, false);
          }],
          // Ereignis-Overlay hinter den Kurven (drawAxes läuft vor dem Zeichnen der Serien)
          drawAxes: [u => { if (!def.draw) self._drawOverlay(u); }],
          draw: [u => { if (def.draw) def.draw(u, self); }],
          setCursor: [u => self._cursor(u)],
        },
      };
      const data = def.getData(this.range[0], this.range[1], this._width());
      chart.u = new uPlot(opts, data, chart.plot);
      chart.u.setScale('x', { min: this.range[0], max: this.range[1] });
      this._bind(chart);
    }

    _bind(chart) {
      const u = chart.u;
      const over = u.over;
      over.addEventListener('mouseenter', () => { this.hovered = chart; });
      over.addEventListener('mouseleave', () => { if (this.hovered === chart) { this.hovered = null; this.tooltip.hidden = true; } });
      over.addEventListener('wheel', e => {
        e.preventDefault();
        const [a, b] = this.range, span = b - a;
        const rect = over.getBoundingClientRect();
        if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
          const d = (e.shiftKey ? e.deltaY : e.deltaX) || e.deltaY;
          const shift = (d / rect.width) * span * (e.deltaMode ? 20 : 1);
          this.setRange(a + shift, b + shift);
        } else {
          const frac = (e.clientX - rect.left) / rect.width;
          const center = a + frac * span;
          const f = Math.exp(Math.max(-1, Math.min(1, e.deltaY * (e.deltaMode ? 0.05 : 0.0025))));
          const ns = span * f;
          this.setRange(center - frac * ns, center + (1 - frac) * ns);
        }
      }, { passive: false });
      // Umschalt+Ziehen oder mittlere Maustaste: verschieben statt Bereich auswählen
      u.root.addEventListener('mousedown', e => {
        if (!(e.shiftKey || e.button === 1)) return;
        e.preventDefault(); e.stopPropagation();
        const x0 = e.clientX, [a, b] = this.range, w = over.clientWidth;
        const move = ev => { const d = (ev.clientX - x0) / w * (b - a); this.setRange(a - d, b - d); };
        const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', up);
      }, true);
      over.addEventListener('dblclick', () => this.reset());
    }

    _key(e) {
      const [a, b] = this.range, span = b - a;
      const c = (a + b) / 2;
      switch (e.key) {
        case 'ArrowLeft': this.setRange(a - span * 0.2, b - span * 0.2); break;
        case 'ArrowRight': this.setRange(a + span * 0.2, b + span * 0.2); break;
        case '+': case '=': this.setRange(c - span / 4, c + span / 4); break;
        case '-': case '_': this.setRange(c - span, c + span); break;
        case 'Home': case '0': this.reset(); break;
        default: return;
      }
      e.preventDefault();
    }

    /** Sichtbaren Bereich setzen (wird auf die Nacht begrenzt), gebündelt per requestAnimationFrame */
    setRange(a, b) {
      const [fa, fb] = this.full;
      let span = Math.max(MIN_SPAN, Math.min(b - a, fb - fa));
      if (a < fa) { a = fa; b = a + span; }
      if (b > fb) { b = fb; a = b - span; }
      a = Math.max(fa, a);
      this.range = [a, a + span];
      if (!this._raf) this._raf = requestAnimationFrame(() => { this._raf = 0; this._apply(); });
    }
    zoomSpan(span) { const c = (this.range[0] + this.range[1]) / 2; this.setRange(c - span / 2, c + span / 2); }
    reset() { this.setRange(this.full[0], this.full[1]); }

    _apply() {
      const [a, b] = this.range;
      for (const ch of this.charts) {
        const u = ch.u;
        if (ch.def.dynamic) {
          u.batch(() => { u.setData(ch.def.getData(a, b, this._width()), false); u.setScale('x', { min: a, max: b }); });
        } else u.setScale('x', { min: a, max: b });
      }
      this.onRange(a, b);
    }

    resize() {
      const w = this._width();
      for (const ch of this.charts) if (ch.u && Math.abs(ch.u.width - w) > 1) ch.u.setSize({ width: w, height: ch.def.height || 120 });
      if (this.charts.some(c => c.def.dynamic)) this.setRange(...this.range);
    }

    redraw() { for (const ch of this.charts) ch.u.redraw(false); }

    /** Charts neu erzeugen (z. B. nach Themewechsel, damit die Farben stimmen) */
    rebuild() {
      for (const ch of this.charts) { ch.u.destroy(); ch.plot.textContent = ''; this._create(ch); }
    }

    _visibleEvents(u) {
      const a = u.scales.x.min, b = u.scales.x.max;
      return this.events.filter(e => !this.hiddenEvents.has(e.code) && e.t / 1000 <= b && e.t / 1000 + e.durationS >= a);
    }

    _drawOverlay(u) {
      if (!this.overlay || !this.events.length) return;
      const ctx = u.ctx, { left, top, width, height } = u.bbox;
      ctx.save();
      ctx.beginPath(); ctx.rect(left, top, width, height); ctx.clip();
      for (const e of this._visibleEvents(u)) {
        const c = color(RM.eventType(e.code).color);
        const x0 = u.valToPos(e.t / 1000, 'x', true);
        if (e.durationS > 0) {
          const x1 = u.valToPos(e.t / 1000 + e.durationS, 'x', true);
          ctx.fillStyle = alpha(c, 0.16);
          ctx.fillRect(x0, top, Math.max(2, x1 - x0), height);
        }
        ctx.fillStyle = alpha(c, 0.55);
        ctx.fillRect(Math.round(x0) - 1, top, Math.max(1, 1.5 * uPlot.pxRatio), height);
      }
      ctx.restore();
    }

    _cursor(u) {
      if (!this.hovered || this.hovered.u !== u) return;
      const tip = this.tooltip;
      if (u.cursor.left == null || u.cursor.left < 0) { tip.hidden = true; return; }
      const x = u.posToVal(u.cursor.left, 'x');
      const rows = [];
      for (const ch of this.charts) {
        if (!ch.def.valuesAt) continue;
        for (const r of ch.def.valuesAt(x, ch.u)) rows.push(r);
      }
      tip.innerHTML = `<div class="t-time">${U.fmtDateTime(x * 1000)}</div><table>${rows.map(r =>
        `<tr><td><span class="sw" style="background:${color(r.color)}"></span>${U.escapeHtml(r.name)}</td><td>${r.value == null ? '–' : U.escapeHtml(typeof r.value === 'number' ? U.fmtNum(r.value, r.dec ?? 1) : r.value)}${r.unit ? ' ' + U.escapeHtml(r.unit) : ''}</td></tr>`).join('')}</table>`;
      tip.hidden = false;
      const w = tip.offsetWidth, h = tip.offsetHeight;
      // Position aus der Plotfläche + Cursor berechnen (uPlots eigener mousemove läuft vor unserem Listener)
      const rect = u.over.getBoundingClientRect();
      const mx = rect.left + u.cursor.left, my = rect.top + (u.cursor.top ?? 0);
      let left = mx + 16, top = my + 12;
      if (left + w > window.innerWidth - 8) left = mx - w - 16;
      if (top + h > window.innerHeight - 8) top = window.innerHeight - h - 8;
      tip.style.left = `${left}px`; tip.style.top = `${top}px`;
    }

    /** Bilder aller Charts (für PDF), auf weißem Grund */
    images() {
      return this.charts.map(ch => capture(ch.u, ch.def.title + (ch.def.unit ? ` (${ch.def.unit})` : ''),
        ch.def.kind === 'events' ? [] : (ch.def.series || [])));
    }

    destroy() {
      cancelAnimationFrame(this._raf);
      this._ro.disconnect();
      for (const ch of this.charts) { ch.u.destroy(); ch.card.remove(); }
      this.charts = [];
      this.tooltip.hidden = true;
    }
  }

  /** uPlot-Canvas als PNG auf weißem Grund (für den PDF-Export) */
  function capture(u, title, series = []) {
    const src = u.ctx.canvas;
    const c = document.createElement('canvas');
    c.width = src.width; c.height = src.height;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(src, 0, 0);
    return { title, dataUrl: c.toDataURL('image/png'), w: c.width, h: c.height,
      legend: series.map(s => ({ name: s.name, color: color(s.color), dash: !!s.dash })) };
  }

  function autoRange(mn, mx, zero) {
    if (mn == null || mx == null || !isFinite(mn) || !isFinite(mx)) return [0, 1];
    if (zero && mn > 0) mn = 0;
    const pad = (mx - mn) * 0.08 || 1;
    return [mn < 0 ? mn - pad : mn, mx + pad];
  }

  /** Binärsuche: letzter Index mit arr[i] <= v */
  function bisect(arr, v) {
    let lo = 0, hi = arr.length - 1, r = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (arr[m] <= v) { r = m; lo = m + 1; } else hi = m - 1; }
    return r;
  }

  RM.charts = { ChartGroup, bisect, color, alpha, autoRange, capture };
})(typeof globalThis !== 'undefined' ? globalThis : window);
