/* SPDX-License-Identifier: Unlicense
 * Linke Seitenleiste: Kalender, Sessions der Nacht, Nacht-Zusammenfassung, Kanal- und
 * Ereignis-Schalter, Geräteinfo. Wird bei jeder Zustandsänderung neu gezeichnet (klein, schnell).
 */
(function (g) {
  'use strict';
  const RM = g.RM;
  const U = RM.util;
  const t = (s, p) => RM.i18n.t(s, p);

  let el, calMonth = null;

  function init(container) {
    el = container;
    RM.bus.on('state', ({ patch }) => {
      if ('selectedDay' in patch && patch.selectedDay) calMonth = patch.selectedDay.slice(0, 7);
      render();
    });
  }

  function render() {
    const st = RM.state.get();
    if (!el || !st.model) return;
    const focusId = el.contains(document.activeElement) ? document.activeElement.id : null;
    el.textContent = '';
    el.append(U.el('button', {
      class: 'btn icon sidebar-toggle', type: 'button', id: 'sidebar-toggle', 'aria-expanded': String(!st.sidebarCollapsed), 'aria-controls': 'sidebar',
      'aria-label': t(st.sidebarCollapsed ? 'Seitenleiste ausklappen' : 'Seitenleiste einklappen'),
      onclick: () => RM.state.set({ sidebarCollapsed: !st.sidebarCollapsed }),
    }, st.sidebarCollapsed ? '»' : '«'));
    if (st.sidebarCollapsed) return;
    el.append(calendar(st), sessionsSection(st), summarySection(st), channelSection(st), eventSection(st), deviceSection(st));
    // Fokus nach dem Neuzeichnen wiederherstellen (Tastaturbedienung)
    if (focusId) document.getElementById(focusId)?.focus();
  }

  /* --------------------------------------------------------------- Kalender */
  function calendar(st) {
    const M = st.model;
    const keys = [...M.days.keys()];
    if (!calMonth) calMonth = (st.selectedDay || keys[keys.length - 1]).slice(0, 7);
    const [y, m] = calMonth.split('-').map(Number);
    const first = Date.UTC(y, m - 1, 1);
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const lead = (new Date(first).getUTCDay() + 6) % 7;     // Montag = 0
    const monthName = U.fmtMonth(first);
    const minMonth = keys[0]?.slice(0, 7), maxMonth = keys[keys.length - 1]?.slice(0, 7);
    const shift = n => { const d = new Date(Date.UTC(y, m - 1 + n, 1)); calMonth = `${d.getUTCFullYear()}-${U.pad(d.getUTCMonth() + 1)}`; render(); };

    const sec = U.el('section', { 'aria-labelledby': 'cal-h' });
    sec.append(U.el('div', { class: 'cal-head' },
      U.el('button', { class: 'btn icon small', type: 'button', id: 'cal-prev', 'aria-label': t('Vorheriger Monat'), disabled: calMonth <= minMonth, onclick: () => shift(-1) }, '‹'),
      U.el('strong', { id: 'cal-h' }, monthName),
      U.el('button', { class: 'btn icon small', type: 'button', id: 'cal-next', 'aria-label': t('Nächster Monat'), disabled: calMonth >= maxMonth, onclick: () => shift(1) }, '›')));
    const grid = U.el('div', { class: 'cal-grid', role: 'group', 'aria-label': `${t('Kalender')} ${monthName}` });
    for (const d of U.weekdaysMon()) grid.append(U.el('div', { class: 'dow', 'aria-hidden': 'true' }, d));
    for (let i = 0; i < lead; i++) grid.append(U.el('div'));
    for (let d = 1; d <= daysInMonth; d++) {
      const key = `${calMonth}-${U.pad(d)}`;
      const day = M.days.get(key);
      const s = day?.stats;
      const cls = ['cal-day'];
      if (s?.used) cls.push('used');
      if (s?.detail) cls.push('detail');
      if (s?.used && s.usageS < 4 * 3600) cls.push('short');
      const desc = !day ? t('keine Daten') : !s.used ? t('keine Nutzung') : `${U.fmtHM(s.usageS)}, AHI ${U.fmtNum(s.ahi)}${s.detail ? `, ${t('Detaildaten')}` : ''}`;
      grid.append(U.el('button', {
        class: cls.join(' '), type: 'button', id: `cal-${key}`, disabled: !day, 'aria-pressed': String(st.selectedDay === key),
        'aria-label': `${U.fmtWeekday(key)} ${U.fmtDayKey(key)}: ${desc}`, title: desc,
        onclick: () => RM.state.set({ selectedDay: key, excludedSessions: [] }),
      }, String(d)));
    }
    sec.append(grid, U.el('div', { class: 'cal-legend', 'aria-hidden': 'true' },
      U.el('span', {}, t('genutzt')), U.el('span', { class: 'l-detail' }, t('mit Detaildaten')), U.el('span', { class: 'l-short' }, '< 4 h')));
    return sec;
  }

  /* --------------------------------------------------------------- Sessions */
  function sessionsSection(st) {
    const day = st.model.days.get(st.selectedDay);
    const sec = U.el('section', {}, U.el('h2', {}, t('Sessions der Nacht')));
    if (!day || !day.sessions.length) {
      sec.append(U.el('p', { class: 'hint' }, day?.str?.used ? t('{n} Nutzungsintervall(e) laut Tageswerten, keine Detaildaten.', { n: day.str.intervals.length }) : t('Keine Sessions.')));
      return sec;
    }
    for (const s of day.sessions) {
      const id = `sess-${s.id}`;
      const cb = U.el('input', { type: 'checkbox', id, checked: !st.excludedSessions.includes(s.id),
        onchange: e => {
          const ex = new Set(RM.state.get().excludedSessions);
          if (e.target.checked) ex.delete(s.id); else ex.add(s.id);
          RM.state.set({ excludedSessions: [...ex] });
        } });
      sec.append(U.el('div', { class: 'session-item' }, cb, U.el('label', { for: id, class: 'tabular' },
        `${U.fmtTime(s.start, false)} – ${U.fmtTime(s.end, false)}`, U.el('br'),
        U.el('small', { class: 'hint' }, `${U.fmtHM(s.durationS)} · ${s.events.length} ${t('Ereignisse')}`))));
    }
    return sec;
  }

  /* --------------------------------------------------------------- Zusammenfassung */
  function summarySection(st) {
    const day = st.model.days.get(st.selectedDay);
    const sec = U.el('section', {}, U.el('h2', {}, t('Nacht-Zusammenfassung')));
    if (!day) return sec;
    const s = RM.analytics.stats.dayStats(day, st.excludedSessions);
    const dl = U.el('dl', { class: 'kv' });
    const row = (k, v) => dl.append(U.el('dt', {}, t(k)), U.el('dd', {}, v));
    row('Nutzung', s.used ? U.fmtHM(s.usageS) : '–');
    row('AHI', s.ahi != null ? `${U.fmtNum(s.ahi)} /h` : '–');
    if (s.detail) {
      for (const ty of RM.eventTypes) if (s.counts[ty.code]) dl.append(U.el('dt', {}, `${t(ty.label)} (${ty.code})`), U.el('dd', {}, String(s.counts[ty.code])));
      if (!s.counts.A && !s.counts.H) row('Ereignisse', '0');
    }
    row('IPAP 95 %', s.ipap?.p95 != null ? `${U.fmtNum(s.ipap.p95)} cmH₂O` : '–');
    row('EPAP 95 %', s.epap?.p95 != null ? `${U.fmtNum(s.epap.p95)} cmH₂O` : '–');
    row('Leck 95 %', s.leak?.p95 != null ? `${U.fmtNum(s.leak.p95)} l/min` : '–');
    if (s.mode) row('Modus', t(s.mode));
    if (s.mask) row('Maske', t(s.mask));
    if (s.selfTest) row('Selbsttest AHI', s.selfTest.ok ? `✓ ${t('stimmt')}` : `⚠ ${t('Abweichung')}`);
    sec.append(dl);
    return sec;
  }

  /* --------------------------------------------------------------- Schalter */
  function switchRow(id, label, checked, onToggle, { swatch, note, disabled, evSwatch } = {}) {
    const btn = U.el('button', { class: 'switch', role: 'switch', type: 'button', id, 'aria-checked': String(checked && !disabled), disabled: !!disabled,
      onclick: () => onToggle(!checked) });
    return U.el('div', { class: 'switch-row' },
      swatch ? U.el('span', { class: `swatch${evSwatch ? ' ev' : ''}`, style: `background:${RM.charts.color(swatch)}`, 'aria-hidden': 'true' }) : null,
      U.el('label', { for: id }, label, note ? U.el('span', { class: 'note' }, note) : null), btn);
  }

  function channelSection(st) {
    const day = st.model.days.get(st.selectedDay);
    const sessions = day ? day.sessions.filter(s => !st.excludedSessions.includes(s.id)) : [];
    const sec = U.el('section', {}, U.el('h2', {}, t('Kurven')));
    for (const ch of RM.channels) {
      const av = RM.channelAvailability(ch, sessions);
      const color = ch.wave?.[0]?.color || ch.breath?.[0]?.color || ch.oxi?.color;
      sec.append(switchRow(`ch-${ch.id}`, t(ch.label), !st.hiddenChannels.includes(ch.id), on => {
        const h = new Set(RM.state.get().hiddenChannels);
        if (on) h.delete(ch.id); else h.add(ch.id);
        RM.state.set({ hiddenChannels: [...h] });
      }, { swatch: ch.kind === 'events' ? null : color, note: av.ok ? null : t(av.note), disabled: !av.ok }));
    }
    return sec;
  }

  function eventSection(st) {
    const M = st.model;
    const present = new Set(M.sessions.flatMap(s => s.events.map(e => e.code)));
    const sec = U.el('section', {}, U.el('h2', {}, t('Ereignistypen')));
    for (const ty of RM.eventTypes) {
      const ok = present.has(ty.code);
      sec.append(switchRow(`ev-${ty.code}`, `${ty.code} – ${t(ty.label)}`, !st.hiddenEvents.includes(ty.code), on => {
        const h = new Set(RM.state.get().hiddenEvents);
        if (on) h.delete(ty.code); else h.add(ty.code);
        RM.state.set({ hiddenEvents: [...h] });
      }, { swatch: ty.color, evSwatch: true, disabled: !ok, note: ok ? null : t('im Export nicht vorhanden') }));
    }
    sec.append(switchRow('ev-overlay', t('Ereignisse auf den Kurven markieren'), st.eventOverlay, on => RM.state.set({ eventOverlay: on })));
    return sec;
  }

  function deviceSection(st) {
    const d = st.model.device;
    const sec = U.el('section', {}, U.el('h2', {}, t('Gerät')));
    const dl = U.el('dl', { class: 'kv' });
    const row = (k, v) => dl.append(U.el('dt', {}, t(k)), U.el('dd', {}, v ?? '–'));
    row('Produkt', d.product?.replace(/_/g, ' '));
    row('Modell-ID', d.model);
    row('Seriennummer', st.showPII ? d.serial : U.maskSerial(d.serial));
    row('Firmware/FS', d.fsVersion);
    const p = st.model.settings.programs[0];
    if (p) row('Aktives Programm', `${p.name} · ${t(p.mode)}`);
    sec.append(dl);
    return sec;
  }

  RM.sidebar = { init, render };
})(typeof globalThis !== 'undefined' ? globalThis : window);
