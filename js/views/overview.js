/* SPDX-License-Identifier: Unlicense
 * Langzeit-Statistik: Trends über mehrere Nächte aus den Tageswerten (STR + Detaildaten).
 * Je Chart eine Einheit (keine Doppelachsen). Ein Klick auf einen Tag öffnet die Tagesansicht.
 */
(function (g) {
  'use strict';
  const RM = g.RM;
  const U = RM.util;
  const { color, capture, autoRange } = RM.charts;
  const t = (s, p) => RM.i18n.t(s, p);

  let root, plots = [], custom = null, ro = null;

  const view = {
    id: 'overview', title: 'Langzeit-Statistik', order: 20,
    mount(host) {
      root = U.el('div', { class: 'overview' });
      host.append(root);
      ro = new ResizeObserver(() => resize());
      ro.observe(root);
      render();
    },
    update(ctx, patch) {
      if (!root) return;
      if ('overviewRange' in patch || 'model' in patch || 'theme' in patch || 'selectedDay' in patch) render();
    },
    unmount() { destroy(); ro?.disconnect(); root?.remove(); root = null; },
    async getChartImages() { return plots.map(p => capture(p.u, p.title, p.series)); },
    getContext() { return { days: selectedDays() }; },
  };

  function destroy() { for (const p of plots) p.u.destroy(); plots = []; }

  /** Tage des gewählten Zeitraums */
  function selectedDays() {
    const st = RM.state.get();
    const all = [...st.model.days.values()];
    if (!all.length) return [];
    if (custom) return all.filter(d => d.key >= custom.from && d.key <= custom.to);
    const n = st.overviewRange;
    if (!n) return all;
    const last = all[all.length - 1].key;
    const from = U.addDays(last, -(n - 1));
    return all.filter(d => d.key >= from);
  }
  RM.views.overviewDays = selectedDays;

  function render() {
    destroy();
    root.textContent = '';
    const st = RM.state.get();
    const all = [...st.model.days.values()];
    const days = selectedDays();
    const stats = days.map(d => d.stats);
    const r = RM.analytics.stats.rangeStats(stats);

    // ---- Zeitraumwahl
    const ctrl = U.el('div', { class: 'overview-controls', role: 'group', 'aria-label': t('Zeitraum') });
    for (const [n, label] of [[7, t('{n} Tage', { n: 7 })], [14, t('{n} Tage', { n: 14 })], [30, t('{n} Tage', { n: 30 })], [90, t('{n} Tage', { n: 90 })], [0, t('Alle')]]) {
      ctrl.append(U.el('button', { class: 'btn small', type: 'button', 'aria-pressed': String(!custom && st.overviewRange === n),
        onclick: () => { custom = null; RM.state.set({ overviewRange: n }); } }, label));
    }
    const from = U.el('input', { type: 'date', 'aria-label': t('Von'), min: all[0]?.key, max: all[all.length - 1]?.key, value: days[0]?.key || '' });
    const to = U.el('input', { type: 'date', 'aria-label': t('Bis'), min: all[0]?.key, max: all[all.length - 1]?.key, value: days[days.length - 1]?.key || '' });
    const apply = () => { if (from.value && to.value && from.value <= to.value) { custom = { from: from.value, to: to.value }; render(); } };
    from.addEventListener('change', apply); to.addEventListener('change', apply);
    ctrl.append(U.el('span', { class: 'range-label' }, t('oder')), from, U.el('span', {}, '–'), to);
    root.append(ctrl);

    root.append(U.el('div', { class: 'print-only print-header' },
      U.el('h1', {}, t('Langzeit-Statistik')),
      U.el('p', {}, `${days.length ? `${U.fmtDayKey(days[0].key)} – ${U.fmtDayKey(days[days.length - 1].key)}` : ''} · ${t('{n} Tage', { n: r.days })}`),
      U.el('p', {}, RM.APP.signature())));

    // ---- KPI-Karten
    const kpi = (label, value, unit = '', sub = '') => U.el('div', { class: 'kpi' }, U.el('div', { class: 'label' }, label),
      U.el('div', { class: 'value tabular' }, value, unit ? U.el('small', {}, unit) : null), sub ? U.el('div', { class: 'sub' }, sub) : null);
    root.append(U.el('div', { class: 'kpis', role: 'group', 'aria-label': t('Kennzahlen des Zeitraums') },
      kpi(t('Tage genutzt'), `${r.daysUsed} / ${r.days}`, '', t('{n} Tage ≥ 4 h ({p} %)', { n: r.daysOver4h, p: U.fmtNum(r.compliancePct, 0) })),
      kpi(t('Ø Nutzung'), U.fmtHM(r.avgUsageUsedS), '', t('über alle Tage {v}', { v: U.fmtHM(r.avgUsageAllS) })),
      kpi(t('AHI (gewichtet)'), U.fmtNum(r.ahi, 1), '/h', `AI ${U.fmtNum(r.ai)} · ${t('max.')} ${U.fmtNum(r.ahiMax)}`),
      kpi(t('IPAP 95 % (Median)'), U.fmtNum(r.ipap95), 'cmH₂O', `Median ${U.fmtNum(r.ipapMedian)}`),
      kpi(t('EPAP 95 % (Median)'), U.fmtNum(r.epap95), 'cmH₂O', `Median ${U.fmtNum(r.epapMedian)}`),
      kpi(t('Leckage 95 % (Median)'), U.fmtNum(r.leak95), 'l/min', `Median ${U.fmtNum(r.leakMedian)}`),
      kpi(t('Minutenvolumen'), U.fmtNum(r.mvMedian), 'l/min', `Vt ${U.fmtNum(r.tvMedian, 0)} ml · ${t('AF')} ${U.fmtNum(r.rrMedian, 0)}`),
      kpi(t('Tage mit Detaildaten'), String(r.detailDays), '', r.counts.H != null ? `${r.counts.A || 0} A · ${r.counts.H || 0} H` : ''),
    ));
    root.append(U.el('p', { class: 'hint' }, t('Apnoen sind in diesem Export nicht nach obstruktiv/zentral (OA/CA) klassifiziert; AHI = AI (Apnoen) + HI (Hypopnoen). Klick auf einen Tag öffnet die Tagesansicht.')));

    if (!days.length) return;
    const x = days.map(d => U.dayKeyToMs(d.key) / 1000);
    const v = f => stats.map(s => { const val = s.used ? f(s) : null; return val == null || !isFinite(val) ? null : val; });

    addPlot('Nutzungsdauer', 'h', x, [{ name: 'Nutzung', color: '--s1', bars: true, data: v(s => s.usageS / 3600), dec: 2 }], { refLine: 4, refLabel: '4 h' });
    addPlot('AHI', '/h', x, [
      { name: 'AHI gesamt (AI + HI)', color: '--s7', bars: true, data: v(s => s.ahi) },
      { name: 'davon AI (Apnoen)', color: '--s2', bars: true, data: v(s => s.ai) },
    ], { refLine: 5, refLabel: '5/h' });
    addPlot('Druck', 'cmH₂O', x, [
      { name: 'IPAP 95 %', color: '--s2', data: v(s => s.ipap?.p95) },
      { name: 'IPAP Median', color: '--s2', dash: [5, 4], data: v(s => s.ipap?.median) },
      { name: 'EPAP 95 %', color: '--s3', data: v(s => s.epap?.p95) },
      { name: 'EPAP Median', color: '--s3', dash: [5, 4], data: v(s => s.epap?.median) },
    ]);
    addPlot('Leckage', 'l/min', x, [
      { name: 'Leck 95 %', color: '--s1', data: v(s => s.leak?.p95) },
      { name: 'Leck Median', color: '--s1', dash: [5, 4], data: v(s => s.leak?.median) },
    ]);
    addPlot('Ventilation (Median)', 'l/min', x, [
      { name: 'Minutenvolumen', color: '--s1', data: v(s => s.mv?.median) },
      { name: 'Alv. Ventilation', color: '--s2', data: v(s => s.va?.median) },
    ]);
    addPlot('Atemzugvolumen (Median)', 'ml', x, [{ name: 'Vt', color: '--s1', data: v(s => s.tv?.median), dec: 0 }]);
    addPlot('Atemfrequenz (Median)', '/min', x, [{ name: 'AF', color: '--s1', data: v(s => s.rr?.median), dec: 0 }]);
    resize();
  }

  function addPlot(title, unit, x, series, { refLine, refLabel } = {}) {
    title = t(title);
    series = series.map(s => ({ ...s, name: t(s.name) }));
    const card = U.el('section', { class: 'chart-card', tabindex: '0', 'aria-label': t('{title} je Tag. Werte auch im Tab „Daten-Tabelle“.', { title }) },
      U.el('h3', {}, title, U.el('span', { class: 'unit' }, unit)));
    const host = U.el('div');
    card.append(host);
    root.append(card);
    const muted = U.cssVar('--muted'), grid = U.cssVar('--grid'), axis = U.cssVar('--axis');
    const nBars = series.filter(s => s.bars).length;
    const opts = {
      width: Math.max(300, root.clientWidth - 24), height: 160,
      tzDate: ts => uPlot.tzDate(new Date(ts * 1e3), 'UTC'),
      scales: { x: { time: true, range: (u, a, b) => [a - 43200, b + 43200] }, y: { range: (u, a, b) => autoRange(a, Math.max(b ?? 0, refLine ?? 0), true) } },
      series: [{ label: t('Tag'), value: (u, val) => (val == null ? '–' : `${U.fmtWeekday(U.dayKey(val * 1000))} ${U.fmtDate(val * 1000)}`) },
        ...series.map(s => ({
          label: s.name, stroke: color(s.color), width: s.bars ? 0 : 2, dash: s.dash,
          fill: s.bars ? color(s.color) : undefined,
          paths: s.bars ? uPlot.paths.bars({ size: [nBars > 1 ? 0.7 : 0.7, 28], radius: 0.15 }) : undefined,
          points: { show: !s.bars, size: 5, fill: color(s.color) },
          spanGaps: false,
          value: (u, val) => (val == null ? '–' : U.fmtNum(val, s.dec ?? 1)),
        }))],
      axes: [
        { stroke: muted, grid: { stroke: grid }, ticks: { stroke: axis }, space: 60,
          values: (u, splits) => splits.map(v => { const d = new Date(v * 1000); return U.fmtDayShort(v * 1000); }) },
        { stroke: muted, grid: { stroke: grid }, ticks: { stroke: axis }, size: 48, space: 22 },
      ],
      cursor: { sync: { key: 'overview' }, drag: { x: true, y: false } },
      legend: { live: true },
      hooks: {
        draw: [u => {
          if (refLine == null) return;
          const y = u.valToPos(refLine, 'y', true);
          const ctx = u.ctx;
          ctx.save();
          ctx.strokeStyle = muted; ctx.setLineDash([4 * uPlot.pxRatio, 4 * uPlot.pxRatio]); ctx.lineWidth = uPlot.pxRatio;
          ctx.beginPath(); ctx.moveTo(u.bbox.left, y); ctx.lineTo(u.bbox.left + u.bbox.width, y); ctx.stroke();
          ctx.fillStyle = muted; ctx.font = `${11 * uPlot.pxRatio}px system-ui, sans-serif`;
          ctx.textAlign = 'right'; ctx.fillText(`Ref. ${refLabel}`, u.bbox.left + u.bbox.width - 4 * uPlot.pxRatio, y - 4 * uPlot.pxRatio);
          ctx.restore();
        }],
      },
    };
    const u = new uPlot(opts, [x, ...series.map(s => s.data)], host);
    u.over.addEventListener('click', () => {
      const i = u.cursor.idx;
      if (i == null) return;
      RM.state.set({ selectedDay: U.dayKey(x[i] * 1000), view: 'daily' });
    });
    u.over.style.cursor = 'pointer';
    plots.push({ u, title: `${title} (${unit})`, series });
  }

  function resize() {
    if (!root) return;
    const w = Math.max(300, root.clientWidth - 24);
    for (const p of plots) if (Math.abs(p.u.width - w) > 1) p.u.setSize({ width: w, height: 160 });
  }

  RM.views.register(view);
})(typeof globalThis !== 'undefined' ? globalThis : window);
