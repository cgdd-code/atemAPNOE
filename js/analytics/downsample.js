/* SPDX-License-Identifier: Unlicense
 * Min/Max-Downsampling für Wellenformen: hält die Darstellung bei 25-Hz-Daten (bis 630.000 Punkte
 * je Session) flüssig. Pro Pixel-Bucket werden Minimum und Maximum in der richtigen Reihenfolge
 * ausgegeben, sodass Spitzen erhalten bleiben. Lücken zwischen Sessions werden mit null getrennt.
 */
(function (g) {
  'use strict';
  const RM = g.RM;

  /**
   * segments: [{ t0 (s), rate (Hz), data: Float32Array }], sortiert nach t0
   * [xmin, xmax] in Sekunden; buckets ≈ Zielauflösung in Pixeln
   * → { x: number[], y: (number|null)[] }
   */
  function minmax(segments, xmin, xmax, buckets) {
    const x = [], y = [];
    for (const seg of segments) {
      const n = seg.data.length;
      const t1 = seg.t0 + (n - 1) / seg.rate;
      if (t1 < xmin || seg.t0 > xmax) continue;
      let i0 = Math.max(0, Math.floor((xmin - seg.t0) * seg.rate) - 1);
      let i1 = Math.min(n - 1, Math.ceil((xmax - seg.t0) * seg.rate) + 1);
      if (x.length) { x.push(seg.t0 - 1e-3); y.push(null); }          // Lücke zur vorigen Session
      const count = i1 - i0 + 1;
      const segBuckets = Math.max(1, Math.round(buckets * Math.min(1, (Math.min(t1, xmax) - Math.max(seg.t0, xmin)) / (xmax - xmin || 1))));
      if (count <= segBuckets * 2) {
        for (let i = i0; i <= i1; i++) { const v = seg.data[i]; x.push(seg.t0 + i / seg.rate); y.push(Number.isNaN(v) ? null : v); }
        continue;
      }
      const step = count / segBuckets;
      for (let b = 0; b < segBuckets; b++) {
        const a = i0 + Math.floor(b * step), e = Math.min(i1, i0 + Math.floor((b + 1) * step) - 1);
        let mn = Infinity, mx = -Infinity, imn = a, imx = a;
        for (let i = a; i <= e; i++) {
          const v = seg.data[i];
          if (v < mn) { mn = v; imn = i; }
          if (v > mx) { mx = v; imx = i; }
        }
        if (mn === Infinity) { x.push(seg.t0 + a / seg.rate); y.push(null); continue; }
        if (imn === imx) { x.push(seg.t0 + imn / seg.rate); y.push(mn); }
        else if (imn < imx) { x.push(seg.t0 + imn / seg.rate, seg.t0 + imx / seg.rate); y.push(mn, mx); }
        else { x.push(seg.t0 + imx / seg.rate, seg.t0 + imn / seg.rate); y.push(mx, mn); }
      }
    }
    return { x, y };
  }

  /** Feste, robuste y-Grenzen (Perzentile) für stabile Achsen beim Zoomen */
  function robustRange(segments, lo = 0.002, hi = 0.998, pad = 0.08) {
    const sample = [];
    for (const seg of segments) {
      const step = Math.max(1, Math.floor(seg.data.length / 50000));
      for (let i = 0; i < seg.data.length; i += step) { const v = seg.data[i]; if (!Number.isNaN(v)) sample.push(v); }
    }
    if (!sample.length) return [0, 1];
    sample.sort((a, b) => a - b);
    const a = sample[Math.floor(lo * (sample.length - 1))], b = sample[Math.floor(hi * (sample.length - 1))];
    const p = (b - a) * pad || 1;
    return [a - p, b + p];
  }

  RM.analytics.downsample = { minmax, robustRange };
})(typeof globalThis !== 'undefined' ? globalThis : window);
