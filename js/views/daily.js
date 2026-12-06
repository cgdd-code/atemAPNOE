/* SPDX-License-Identifier: Unlicense
 * Tagesansicht: synchronisierte Zeitreihen einer Nacht (Nutzungstag 12:00 → 12:00).
 * Wellenformen (25 Hz) werden erst bei Auswahl der Nacht geladen und beim Zoomen per Min/Max dezimiert.
 * Atemzugwerte (BBB) liegen bereits im Modell. Ereignisse werden mit Dauer dargestellt.
 */
(function (g) {
  'use strict';
  const RM = g.RM;
  const U = RM.util;
  const { ChartGroup, bisect, color } = RM.charts;
  const DS = RM.analytics.downsample;
  const t = (s, p) => RM.i18n.t(s, p);

  let root, group, renderToken = 0, current = null;

  const view = {
    id: 'daily', title: 'Tagesansicht', order: 10,

    mount(host) {
      root = U.el('div', { class: 'daily' });
      host.append(root);
      render();
    },

    update(ctx, patch) {
      if (!root) return;
      if ('selectedDay' in patch || 'excludedSessions' in patch || 'hiddenChannels' in patch || 'model' in patch) render();
      else if ('hiddenEvents' in patch && group) { group.hiddenEvents = new Set(ctx.state.hiddenEvents); render(true); }
      else if ('eventOverlay' in patch && group) { group.overlay = ctx.state.eventOverlay; group.redraw(); syncOverlayBtn(); }
      else if ('theme' in patch && group) { group.rebuild(); renderNavigator(); }
      else if ('showPII' in patch) render(true);
      else if (patch.focusTime && group) { group.setRange(patch.focusTime / 1000 - 120, patch.focusTime / 1000 + 120); RM.state.set({ focusTime: null }, { silent: true }); }
    },

    unmount() {
      group?.destroy(); group = null;
      root?.remove(); root = null; current = null;
    },

    async getChartImages() { return group ? group.images() : []; },
    getContext() {
      if (!current) return null;
      return { day: current.day, range: group ? group.range : null };
    },
  };

  async function render(keepRange = false) {
    const token = ++renderToken;
    const st = RM.state.get();
    const M = st.model;
    const oldRange = keepRange && group ? group.range.slice() : null;
    group?.destroy(); group = null;
    root.textContent = '';
    const day = M.days.get(st.selectedDay);
    if (!day) { root.append(U.el('p', { class: 'notice info' }, t('Bitte links im Kalender eine Nacht wählen.'))); return; }
    const sessions = day.sessions.filter(s => !st.excludedSessions.includes(s.id));
    current = { day, sessions };

    root.append(dayHeader(day, sessions));
    if (!sessions.length) { root.append(strPanel(day, M)); return; }

    const loading = U.el('p', { class: 'notice info', role: 'status' }, t('Wellenformen werden geladen …'));
    root.append(loading);
    let waves;
    try {
      waves = await Promise.all(sessions.map(s => RM.parser.resmed.loadWaveforms(s)));
    } catch (e) {
      loading.className = 'notice error';
      loading.textContent = t('Wellenformen konnten nicht gelesen werden: {msg}', { msg: t(e.i18n || e.message, e.params) });
      waves = sessions.map(() => ({}));
    }
    if (token !== renderToken || !root) return;
    loading.remove();

    const data = buildDayData(sessions, waves);
    const toolbar = buildToolbar();
    const nav = U.el('div', { class: 'navigator', role: 'slider', tabindex: '0', 'aria-label': t('Sichtbarer Zeitausschnitt der Nacht') });
    const hint = U.el('p', { class: 'hint' },
      t('Ziehen: Bereich zoomen · Mausrad: zoomen · '), U.el('span', { class: 'kbd' }, t('Umschalt')), t(' + Ziehen/Mausrad: verschieben · Doppelklick: ganze Nacht · Pfeiltasten im fokussierten Chart.'));
    const chartsHost = U.el('div', { class: 'charts' });
    root.append(toolbar.el, nav, hint, chartsHost);

    group = new ChartGroup({
      key: 'day', host: chartsHost, tooltip: document.getElementById('tooltip'),
      onRange: (a, b) => { toolbar.label.textContent = `${U.fmtTime(a * 1000)} – ${U.fmtTime(b * 1000)} (${U.fmtDuration(b - a)})`; renderNavigator(); },
    });
    group.setFull(data.full[0], data.full[1]);
    group.events = data.events;
    group.hiddenEvents = new Set(st.hiddenEvents);
    group.overlay = st.eventOverlay;
    current.data = data; current.nav = nav;

    for (const ch of RM.channels) {
      if (st.hiddenChannels.includes(ch.id)) continue;
      if (!RM.channelAvailability(ch, sessions).ok) continue;
      const def = makeDef(ch, data, st);
      if (def) group.add(def);
    }
    if (oldRange) group.setRange(oldRange[0], oldRange[1]);
    else if (st.focusTime) group.setRange(st.focusTime / 1000 - 120, st.focusTime / 1000 + 120);
    else group.reset();
    if (st.focusTime) RM.state.set({ focusTime: null }, { silent: true });
    setupNavigator(nav);
    syncOverlayBtn();
  }

  /* ------------------------------------------------------------------ Daten des Tages */
  function buildDayData(sessions, waves) {
    const segs = {};
    sessions.forEach((s, i) => {
      for (const [label, w] of Object.entries(waves[i] || {})) {
        (segs[label] ||= []).push({ t0: w.start / 1000, rate: w.rate, data: w.data, unit: w.unit });
      }
      for (const key of ['spo2', 'pulse']) {
        if (s.oximetry[key]) (segs[`oxi:${key}`] ||= []).push({ t0: s.start / 1000, rate: s.oximetry.rate, data: s.oximetry[key] });
      }
    });
    // Atemzüge: Anzeige-Arrays mit null-Lücken zwischen Sessions (x bleibt sortiert, ohne null)
    const bx = [], bcols = {};
    const colNames = new Set();
    for (const s of sessions) if (s.breaths) for (const k of Object.keys(s.breaths.cols)) colNames.add(k);
    for (const k of colNames) bcols[k] = [];
    for (const s of sessions) {
      const b = s.breaths;
      if (!b) continue;
      if (bx.length) { bx.push(bx[bx.length - 1] + 0.001); for (const k of colNames) bcols[k].push(null); }
      for (let i = 0; i < b.n; i++) {
        bx.push(b.t[i] / 1000);
        for (const k of colNames) { const v = b.cols[k]?.[i]; bcols[k].push(v == null || Number.isNaN(v) ? null : v); }
      }
    }
    const events = sessions.flatMap(s => s.events).sort((a, b) => a.t - b.t);
    const full = [Math.min(...sessions.map(s => s.start)) / 1000, Math.max(...sessions.map(s => s.end)) / 1000];
    return { segs, bx, bcols, events, full, sessions };
  }

  function breathSlice(data, cols, a, b) {
    const i0 = Math.max(0, bisect(data.bx, a) - 1), i1 = Math.min(data.bx.length - 1, bisect(data.bx, b) + 1);
    return [data.bx.slice(i0, i1 + 1), ...cols.map(c => data.bcols[c].slice(i0, i1 + 1))];
  }

  function breathValues(data, cols, x) {
    const i = bisect(data.bx, x);
    if (i < 0 || x - data.bx[i] > 20) return cols.map(() => null);
    return cols.map(c => data.bcols[c][i]);
  }

  function waveValue(segs, x) {
    for (const s of segs || []) {
      const i = Math.round((x - s.t0) * s.rate);
      if (i >= 0 && i < s.data.length) { const v = s.data[i]; return Number.isNaN(v) ? null : v; }
    }
    return null;
  }

  /* ------------------------------------------------------------------ Chart-Definitionen */
  function makeDef(ch, data, st) {
    if (ch.kind === 'events') return eventsDef(ch, data, st);
    const waveSeries = (ch.wave || []).filter(w => data.segs[w.label]);
    const breathSeries = (ch.breath || []).filter(b => data.bcols[b.col]);
    const oxiSeries = ch.oxi && data.segs[`oxi:${ch.oxi.key}`] ? [ch.oxi] : [];
    const series = [...waveSeries, ...oxiSeries, ...breathSeries].map(s => ({ name: t(s.name), color: s.color, width: s.width ?? 1.5, dec: ch.id === 'tv' ? 0 : ch.id === 'tite' ? 2 : 1 }));
    if (!series.length) return null;
    const dynamic = waveSeries.length > 0 || oxiSeries.length > 0;
    const waveKeys = [...waveSeries.map(w => w.label), ...oxiSeries.map(o => `oxi:${o.key}`)];
    const bcols = breathSeries.map(b => b.col);

    let yRange = null;
    if (dynamic) {
      const r = DS.robustRange(waveKeys.flatMap(k => data.segs[k]));
      if (ch.id === 'flow') { const m = Math.max(Math.abs(r[0]), Math.abs(r[1])); yRange = [-m, m]; }
      else {
        let hi = r[1];
        for (const c of bcols) for (const v of data.bcols[c]) if (v != null && v + 1 > hi) hi = v + 1;
        yRange = [Math.min(0, r[0]), Math.ceil(hi)];
      }
    }

    const getData = dynamic
      ? (a, b, px) => {
        const tables = waveKeys.map(k => { const d = DS.minmax(data.segs[k], a, b, px); return [d.x, d.y]; });
        if (bcols.length) tables.push(breathSlice(data, bcols, a, b));
        if (tables.length === 1) return tables[0];
        return uPlot.join(tables);
      }
      : () => [data.bx, ...bcols.map(c => data.bcols[c])];

    const valuesAt = x => {
      const out = [];
      waveSeries.forEach(w => out.push({ name: t(w.name), color: w.color, value: waveValue(data.segs[w.label], x), unit: ch.unit, dec: 2 }));
      oxiSeries.forEach(o => out.push({ name: t(o.name), color: o.color, value: waveValue(data.segs[`oxi:${o.key}`], x), unit: ch.unit, dec: 0 }));
      const bv = breathValues(data, bcols, x);
      breathSeries.forEach((b, i) => out.push({ name: t(b.name), color: b.color, value: bv[i], unit: ch.unit, dec: ch.id === 'tv' ? 0 : ch.id === 'tite' ? 2 : 1 }));
      return out;
    };

    return {
      id: ch.id, kind: ch.kind, title: t(ch.label), unit: ch.unit, height: ch.height, series, dynamic, yRange,
      yMin0: ch.id !== 'flow', getData, valuesAt,
      summary: summaryText(ch, data, bcols),
    };
  }

  function summaryText(ch, data, bcols) {
    if (!bcols.length) return '';
    const q = U.quantiles(data.bcols[bcols[0]], [0.5, 0.95]);
    return t('Median {a}, 95. Perzentil {b} {unit}.', { a: U.fmtNum(q[0.5]), b: U.fmtNum(q[0.95]), unit: ch.unit });
  }

  function eventsDef(ch, data, st) {
    const present = RM.eventTypes.map(t => t.code).filter(c => data.events.some(e => e.code === c));
    for (const e of data.events) if (!present.includes(e.code)) present.push(e.code);
    const rows = present.filter(c => !st.hiddenEvents.includes(c));
    if (!rows.length) return null;
    const n = rows.length;
    return {
      id: 'events', kind: 'events', title: t('Ereignisse'), unit: '', height: 62 + n * 26,
      series: [{ name: t('Ereignisse'), color: 'transparent', width: 0 }],
      yRange: [0, n],
      ySplits: () => rows.map((_, i) => n - i - 0.5),
      yValues: (u, splits) => splits.map(v => rows[n - 1 - Math.floor(v)] || ''),
      getData: () => [data.full.slice(), [null, null]],
      draw(u, grp) {
        const ctx = u.ctx, { left, top, width, height } = u.bbox;
        ctx.save(); ctx.beginPath(); ctx.rect(left, top, width, height); ctx.clip();
        const pr = uPlot.pxRatio;
        rows.forEach((code, i) => {
          const yc = u.valToPos(n - i - 0.5, 'y', true);
          ctx.fillStyle = color('--grid');
          ctx.fillRect(left, yc, width, 1);
          const c = color(RM.eventType(code).color);
          ctx.fillStyle = c;
          for (const e of grp._visibleEvents(u)) {
            if (e.code !== code) continue;
            const x0 = u.valToPos(e.t / 1000, 'x', true);
            const x1 = u.valToPos(e.t / 1000 + (e.durationS || 0), 'x', true);
            const w = Math.max(3 * pr, x1 - x0);
            ctx.fillRect(x0, yc - 7 * pr, w, 14 * pr);
          }
        });
        ctx.restore();
      },
      valuesAt(x, u) {
        const tol = u ? (u.scales.x.max - u.scales.x.min) / u.bbox.width * 6 * uPlot.pxRatio : 5;
        return data.events.filter(e => !st.hiddenEvents.includes(e.code) && x >= e.t / 1000 - tol && x <= e.t / 1000 + (e.durationS || 0) + tol)
          .slice(0, 4).map(e => ({ name: `${e.code} – ${t(e.label)}`, color: RM.eventType(e.code).color, value: `${U.fmtTime(e.t)}${e.durationS ? `, ${e.durationS} s` : ''}` }));
      },
      summary: `${data.events.length} ${t('Ereignisse')}: ${present.map(c => `${data.events.filter(e => e.code === c).length} × ${c}`).join(', ')}.`,
    };
  }

  /* ------------------------------------------------------------------ Kopf, Toolbar, Navigator */
  function dayHeader(day, sessions) {
    const s = RM.analytics.stats.dayStats(day, RM.state.get().excludedSessions);
    const kpi = (label, value, unit = '', sub = '') => U.el('div', { class: 'kpi' }, U.el('div', { class: 'label' }, label),
      U.el('div', { class: 'value tabular' }, value, unit ? U.el('small', {}, unit) : null), sub ? U.el('div', { class: 'sub' }, sub) : null);
    const wrap = U.el('div');
    wrap.append(U.el('div', { class: 'print-only print-header' },
      U.el('h1', {}, `${t('Tagesansicht')} ${U.fmtWeekday(day.key)} ${U.fmtDayKey(day.key)}`),
      U.el('p', {}, t('Nutzungstag {a} 12:00 – {b} 12:00 · Gerätezeit', { a: U.fmtDayKey(day.key), b: U.fmtDayKey(U.addDays(day.key, 1)) })),
      U.el('p', {}, RM.APP.signature())));
    wrap.append(U.el('div', { class: 'kpis', role: 'group', 'aria-label': t('Kennzahlen der Nacht') },
      kpi(t('Nutzung'), U.fmtHM(s.usageS), '', s.detail ? t('{n} Session(s)', { n: s.sessions }) : t('nur Tageswerte')),
      kpi('AHI', U.fmtNum(s.ahi, 1), '/h', s.ahiCalc != null && s.ahiStr != null ? t('Gerät {a} · Ereignisse {b}', { a: U.fmtNum(s.ahiStr), b: U.fmtNum(s.ahiCalc) }) : ''),
      kpi(t('Apnoen / Hypopnoen'), s.detail ? `${s.counts.A || 0} / ${s.counts.H || 0}` : '–', '', s.ai != null ? `AI ${U.fmtNum(s.ai)} · HI ${U.fmtNum(s.hi)}` : ''),
      kpi(t('IPAP Median / 95 %'), `${U.fmtNum(s.ipap?.median)} / ${U.fmtNum(s.ipap?.p95)}`, 'cmH₂O'),
      kpi(t('EPAP Median / 95 %'), `${U.fmtNum(s.epap?.median)} / ${U.fmtNum(s.epap?.p95)}`, 'cmH₂O'),
      kpi(t('Leckage Median / 95 %'), `${U.fmtNum(s.leak?.median)} / ${U.fmtNum(s.leak?.p95)}`, 'l/min'),
      kpi(t('Minutenvolumen'), U.fmtNum(s.mv?.median), 'l/min', s.va?.median != null ? t('alveolär {v} l/min', { v: U.fmtNum(s.va.median) }) : ''),
      kpi(t('Spontan getriggert'), U.fmtNum(s.spontTrigger, 0), '%', s.rr?.median != null ? t('AF {v} /min', { v: U.fmtNum(s.rr.median, 0) }) : ''),
    ));
    return wrap;
  }

  function buildToolbar() {
    const label = U.el('span', { class: 'range-label', 'aria-live': 'polite' });
    const btn = (text, fn, aria) => U.el('button', { class: 'btn small', type: 'button', onclick: fn, 'aria-label': t(aria || text) }, t(text));
    const overlay = U.el('button', { class: 'btn small', type: 'button', id: 'btn-overlay', 'aria-pressed': 'true',
      onclick: () => RM.state.set({ eventOverlay: !RM.state.get().eventOverlay }) }, t('Ereignisse auf Kurven'));
    const el = U.el('div', { class: 'toolbar', role: 'toolbar', 'aria-label': t('Zoom') },
      U.el('span', { class: 'range-label' }, t('Zoom:')),
      btn('1 Min', () => group?.zoomSpan(60), 'Zeitfenster 1 Minute'),
      btn('5 Min', () => group?.zoomSpan(300), 'Zeitfenster 5 Minuten'),
      btn('1 Std', () => group?.zoomSpan(3600), 'Zeitfenster 1 Stunde'),
      btn('Ganze Nacht', () => group?.reset()),
      btn('◀', () => group && group.setRange(group.range[0] - (group.range[1] - group.range[0]) * 0.5, group.range[1] - (group.range[1] - group.range[0]) * 0.5), 'Nach links verschieben'),
      btn('▶', () => group && group.setRange(group.range[0] + (group.range[1] - group.range[0]) * 0.5, group.range[1] + (group.range[1] - group.range[0]) * 0.5), 'Nach rechts verschieben'),
      overlay, U.el('span', { class: 'spacer' }), label);
    return { el, label };
  }
  function syncOverlayBtn() {
    const b = root?.querySelector('#btn-overlay');
    if (b) b.setAttribute('aria-pressed', String(RM.state.get().eventOverlay));
  }

  function setupNavigator(nav) {
    renderNavigator();
    const toVal = px => { const [a, b] = group.full; return a + (px / nav.clientWidth) * (b - a); };
    nav.addEventListener('pointerdown', e => {
      if (!group) return;
      nav.setPointerCapture(e.pointerId);
      const rect = nav.getBoundingClientRect();
      const [ra, rb] = group.range, span = rb - ra;
      const x0 = toVal(e.clientX - rect.left);
      const inside = x0 >= ra && x0 <= rb;
      if (!inside) group.setRange(x0 - span / 2, x0 + span / 2);
      const startA = inside ? ra : x0 - span / 2;
      const move = ev => group.setRange(startA + toVal(ev.clientX - rect.left) - x0, startA + toVal(ev.clientX - rect.left) - x0 + span);
      const up = () => { nav.removeEventListener('pointermove', move); nav.removeEventListener('pointerup', up); };
      nav.addEventListener('pointermove', move);
      nav.addEventListener('pointerup', up);
    });
    nav.addEventListener('keydown', e => {
      if (!group) return;
      const [a, b] = group.range, d = (b - a) * 0.2;
      if (e.key === 'ArrowLeft') { group.setRange(a - d, b - d); e.preventDefault(); }
      if (e.key === 'ArrowRight') { group.setRange(a + d, b + d); e.preventDefault(); }
      if (e.key === 'Home') { group.reset(); e.preventDefault(); }
    });
  }

  function renderNavigator() {
    const nav = current?.nav;
    if (!nav || !group) return;
    const [fa, fb] = group.full, span = fb - fa || 1;
    const pct = v => `${((v - fa) / span) * 100}%`;
    nav.textContent = '';
    for (const s of current.data.sessions) {
      nav.append(U.el('div', { class: 'seg', style: `left:${pct(s.start / 1000)};width:${((s.end - s.start) / 1000 / span) * 100}%` }));
    }
    for (const e of current.data.events) {
      if (group.hiddenEvents.has(e.code)) continue;
      nav.append(U.el('div', { class: 'ev', style: `left:${pct(e.t / 1000)};background:${color(RM.eventType(e.code).color)}` }));
    }
    const [a, b] = group.range;
    nav.append(U.el('div', { class: 'win', style: `left:${pct(a)};width:${((b - a) / span) * 100}%` }));
    nav.setAttribute('aria-valuetext', t('{a} bis {b}', { a: U.fmtTime(a * 1000), b: U.fmtTime(b * 1000) }));
  }

  /* ------------------------------------------------------------------ Tage ohne Detaildaten */
  function strPanel(day, M) {
    const wrap = U.el('div');
    const detailDays = [...M.days.values()].filter(d => d.sessions.length);
    const range = detailDays.length ? `${U.fmtDayKey(detailDays[0].key)} – ${U.fmtDayKey(detailDays[detailDays.length - 1].key)}` : t('keinen Tag');
    if (!day.str || !day.str.used) {
      wrap.append(U.el('p', { class: 'notice info' }, t('An diesem Tag wurde das Gerät nicht genutzt.')));
      return wrap;
    }
    wrap.append(U.el('p', { class: 'notice info' },
      t('Für diesen Tag liegen nur Tageswerte (STR.edf) vor. Hochaufgelöste Kurven und Einzelereignisse gibt es in diesem Export für {range}.', { range })));
    const card = U.el('section', { class: 'chart-card' }, U.el('h3', {}, t('Nutzungszeiten') + ' ', U.el('span', { class: 'unit' }, '12:00 – 12:00')));
    const tl = U.el('div', { class: 'str-timeline', role: 'img', 'aria-label': `${t('Nutzungsintervalle')}: ${day.str.intervals.map(i => `${U.fmtTime(i.start, false)}–${U.fmtTime(i.end, false)}`).join(', ')}` });
    const ws = day.windowStart, span = U.DAY_MS;
    for (const i of day.str.intervals) {
      tl.append(U.el('div', { class: 'seg', title: `${U.fmtTime(i.start, false)} – ${U.fmtTime(i.end, false)}`,
        style: `left:${((i.start - ws) / span) * 100}%;width:${Math.max(0.3, ((i.end - i.start) / span) * 100)}%` }));
    }
    const axis = U.el('div', { class: 'str-axis' }, ...[12, 15, 18, 21, 0, 3, 6, 9, 12].map(h => U.el('span', {}, `${U.pad(h)}:00`)));
    card.append(tl, axis);
    const list = U.el('ul', {}, ...day.str.intervals.map(i => U.el('li', { class: 'tabular' }, `${U.fmtDateTime(i.start)} – ${U.fmtTime(i.end)} (${U.fmtHM((i.end - i.start) / 1000)})`)));
    card.append(list);
    wrap.append(card);
    return wrap;
  }

  RM.views.register(view);
  /* Für den Detail-Tagesbericht (js/exporters/pdf-hourly.js): Tagesdaten und Chart-Definitionen teilen. */
  RM.views.dayChartHelpers = { buildDayData, makeDef };
})(typeof globalThis !== 'undefined' ? globalThis : window);
