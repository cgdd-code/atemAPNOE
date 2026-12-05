/* SPDX-License-Identifier: Unlicense
 * Daten-Tabelle: alle geparsten Daten tabellarisch (auch als barrierearme Alternative zu den Charts).
 * Gesundheitsdaten (Diagnose, Körpergröße) und die Seriennummer werden nur bei aktivem Schalter
 * „Sensible Daten“ angezeigt.
 */
(function (g) {
  'use strict';
  const RM = g.RM;
  const U = RM.util;
  const t = (s, p) => RM.i18n.t(s, p);

  let root, sub = 'days';
  const PAGE = 300;

  const view = {
    id: 'table', title: 'Daten-Tabelle', order: 30,
    mount(host) { root = U.el('div'); host.append(root); render(); },
    update(ctx, patch) { if (root && ('model' in patch || 'showPII' in patch || 'selectedDay' in patch)) render(); },
    unmount() { root?.remove(); root = null; },
  };

  const SUBS = [
    ['days', 'Tage'], ['sessions', 'Sessions'], ['events', 'Ereignisse'], ['breaths', 'Atemzüge (Nacht)'],
    ['settings', 'Einstellungen'], ['history', 'Einstellungsverlauf'], ['device', 'Geräteereignisse'],
    ['errorlog', 'Fehlerprotokoll'], ['quality', 'Datenprüfung'],
  ];

  function render() {
    root.textContent = '';
    const bar = U.el('div', { class: 'subtabs', role: 'tablist', 'aria-label': t('Tabellen') });
    const subs = RM.state.get().model?.archive ? [...SUBS, ['archive', 'Archiv / Importe']] : SUBS;
    if (!subs.some(([id]) => id === sub)) sub = 'days';
    for (const [id, label] of subs) {
      bar.append(U.el('button', { class: 'btn small', role: 'tab', type: 'button', 'aria-selected': String(sub === id), 'aria-pressed': String(sub === id),
        onclick: () => { sub = id; render(); } }, t(label)));
    }
    root.append(bar);
    const body = U.el('div', { role: 'tabpanel' });
    root.append(body);
    BUILDERS[sub](body, RM.state.get());
  }

  /** Generische Tabelle: Spalten sortierbar, seitenweise Anzeige */
  function table(host, cols, rows, { onRow, caption } = {}) {
    let sortKey = null, dir = 1, shown = PAGE;
    const wrap = U.el('div', { class: 'table-wrap' });
    const foot = U.el('div', { class: 'table-foot' });
    host.append(wrap, foot);
    const draw = () => {
      let data = rows;
      if (sortKey != null) {
        const c = cols.find(c => c.key === sortKey);
        const val = r => (c.sort ? c.sort(r) : r[c.key]);
        data = rows.slice().sort((a, b) => { const x = val(a), y = val(b); return (x == null) - (y == null) || (x < y ? -dir : x > y ? dir : 0); });
      }
      const tbl = U.el('table', { class: 'data' });
      if (caption) tbl.append(U.el('caption', { class: 'visually-hidden' }, t(caption)));
      const tr = U.el('tr');
      for (const c of cols) {
        const sorted = sortKey === c.key;
        tr.append(U.el('th', { scope: 'col', 'aria-sort': sorted ? (dir > 0 ? 'ascending' : 'descending') : null },
          U.el('button', { type: 'button', onclick: () => { if (sortKey === c.key) dir = -dir; else { sortKey = c.key; dir = 1; } draw(); } },
            c.noT ? c.label : t(c.label), sorted ? (dir > 0 ? ' ▲' : ' ▼') : '')));
      }
      tbl.append(U.el('thead', {}, tr));
      const tb = U.el('tbody');
      for (const r of data.slice(0, shown)) {
        const row = U.el('tr', onRow ? { class: 'clickable', tabindex: '0' } : {});
        for (const c of cols) {
          const v = c.fmt ? c.fmt(r) : r[c.key];
          const td = U.el('td', { class: c.num ? 'num' : null });
          if (v instanceof Node) td.append(v); else td.textContent = v ?? '';
          row.append(td);
        }
        if (onRow) {
          row.addEventListener('click', () => onRow(r));
          row.addEventListener('keydown', e => { if (e.key === 'Enter') onRow(r); });
        }
        tb.append(row);
      }
      tbl.append(tb);
      wrap.textContent = ''; wrap.append(tbl);
      foot.textContent = t('{a} von {b} Zeilen', { a: Math.min(shown, data.length), b: data.length });
      if (shown < data.length) foot.append(U.el('button', { class: 'btn small', type: 'button', onclick: () => { shown += PAGE * 3; draw(); } }, t('Weitere anzeigen')));
    };
    draw();
  }

  const redacted = () => U.el('span', { class: 'redacted' }, t('verborgen (Gesundheitsdaten)'));
  /** Integritätshinweis: Liste übersetzbarer Meldungen oder Einzeltext */
  const noteText = n => (Array.isArray(n) ? n.map(x => t(x)).join('; ') : t(n ?? ''));
  /** PII-Beschreibung; ohne Freigabe werden die Werte (Parameter) verborgen */
  const piiNote = (n, show) => {
    if (n && typeof n === 'object' && n.key) {
      if (show || !n.params) return t(n);
      const masked = Object.fromEntries(Object.entries(n.params).map(([k, v]) => [k, ['k', 'r'].includes(k) ? v : t('(verborgen)')]));
      return t(n.key, masked);
    }
    return t(n ?? '');
  };
  const goDay = (day, focusTime) => RM.state.set({ selectedDay: day, view: 'daily', focusTime: focusTime ?? null });

  const BUILDERS = {
    days(host, st) {
      const days = [...st.model.days.values()].reverse();
      table(host, [
        { key: 'key', label: 'Nutzungstag', fmt: d => `${U.fmtWeekday(d.key)} ${U.fmtDayKey(d.key)}` },
        { key: 'usage', label: 'Nutzung', num: true, sort: d => d.stats.usageS, fmt: d => (d.stats.used ? U.fmtHM(d.stats.usageS) : '–') },
        { key: 'ahi', label: 'AHI', num: true, sort: d => d.stats.ahi, fmt: d => U.fmtNum(d.stats.ahi) },
        { key: 'ai', label: 'AI', num: true, sort: d => d.stats.ai, fmt: d => U.fmtNum(d.stats.ai) },
        { key: 'A', label: 'A', num: true, sort: d => d.stats.counts.A, fmt: d => (d.stats.detail ? d.stats.counts.A || 0 : '') },
        { key: 'H', label: 'H', num: true, sort: d => d.stats.counts.H, fmt: d => (d.stats.detail ? d.stats.counts.H || 0 : '') },
        { key: 'ipap', label: 'IPAP 95 %', num: true, sort: d => d.stats.ipap?.p95, fmt: d => U.fmtNum(d.stats.ipap?.p95) },
        { key: 'epap', label: 'EPAP 95 %', num: true, sort: d => d.stats.epap?.p95, fmt: d => U.fmtNum(d.stats.epap?.p95) },
        { key: 'leak', label: 'Leck 95 %', num: true, sort: d => d.stats.leak?.p95, fmt: d => U.fmtNum(d.stats.leak?.p95) },
        { key: 'mv', label: 'MV Median', num: true, sort: d => d.stats.mv?.median, fmt: d => U.fmtNum(d.stats.mv?.median) },
        { key: 'tv', label: 'Vt Median', num: true, sort: d => d.stats.tv?.median, fmt: d => U.fmtNum(d.stats.tv?.median, 0) },
        { key: 'mask', label: 'Maske', fmt: d => t(d.stats.mask ?? '') },
        { key: 'detail', label: 'Detail', fmt: d => (d.stats.detail ? t('ja') : '') },
        ...(st.model.archive ? [{ key: 'src', label: 'Quelle', sort: d => st.model.archive.daySource[d.key], fmt: d => (st.model.archive.daySource[d.key] ? `#${st.model.archive.daySource[d.key]}` : '') }] : []),
      ], days, { onRow: d => goDay(d.key), caption: 'Tageswerte' });
    },
    sessions(host, st) {
      table(host, [
        { key: 'id', label: 'Session' },
        ...(st.model.archive ? [{ key: 'src', label: 'Quelle', sort: s => st.model.archive.sessionSource[s.id], fmt: s => (st.model.archive.sessionSource[s.id] ? `#${st.model.archive.sessionSource[s.id]}` : '') }] : []),
        { key: 'utilDay', label: 'Nutzungstag', fmt: s => U.fmtDayKey(s.utilDay) },
        { key: 'start', label: 'Start', fmt: s => U.fmtDateTime(s.start) },
        { key: 'end', label: 'Ende', fmt: s => U.fmtDateTime(s.end) },
        { key: 'durationS', label: 'Dauer', num: true, fmt: s => U.fmtDuration(s.durationS) },
        { key: 'ahi', label: 'AHI', num: true, sort: s => s.stats.ahi, fmt: s => U.fmtNum(s.stats.ahi) },
        { key: 'A', label: 'A', num: true, sort: s => s.stats.counts.A || 0, fmt: s => s.stats.counts.A || 0 },
        { key: 'H', label: 'H', num: true, sort: s => s.stats.counts.H || 0, fmt: s => s.stats.counts.H || 0 },
        { key: 'breaths', label: 'Atemzüge', num: true, sort: s => s.breaths?.n, fmt: s => s.breaths?.n ?? 0 },
        { key: 'endSource', label: 'Ende aus', fmt: s => t(s.endSource) },
        { key: 'missing', label: 'Fehlende Dateien', fmt: s => s.missing.join(', ') },
      ], st.model.sessions.slice().reverse(), { onRow: s => goDay(s.utilDay), caption: 'Sessions' });
    },
    events(host, st) {
      const rows = st.model.sessions.flatMap(s => s.events.map(e => ({ ...e, session: s.id, day: s.utilDay }))).reverse();
      table(host, [
        { key: 't', label: 'Zeit', fmt: e => U.fmtDateTime(e.t) },
        { key: 'code', label: 'Code' },
        { key: 'label', label: 'Ereignis', fmt: e => t(e.label) },
        { key: 'durationS', label: 'Dauer (s)', num: true },
        { key: 'session', label: 'Session' },
      ], rows, { onRow: e => goDay(e.day, e.t), caption: 'Ereignisse' });
    },
    breaths(host, st) {
      const day = st.model.days.get(st.selectedDay);
      const sessions = day ? day.sessions : [];
      if (!sessions.length) { host.append(U.el('p', { class: 'notice info' }, t('Für die gewählte Nacht liegen keine Atemzugdaten vor.'))); return; }
      const rows = [];
      for (const s of sessions) {
        const b = s.breaths;
        if (!b) continue;
        for (let i = 0; i < b.n; i++) rows.push({ t: b.t[i], i, b });
      }
      const col = (k, label, dec = 1) => ({ key: k, label, num: true, sort: r => r.b.cols[k]?.[r.i], fmt: r => U.fmtNum(r.b.cols[k]?.[r.i], dec) });
      host.append(U.el('p', { class: 'hint' }, t('{n} Atemzüge am {d}. Trigger/Cycle 1 = spontan, 2/3 = maschinell.', { n: rows.length, d: U.fmtDayKey(st.selectedDay) })));
      table(host, [
        { key: 't', label: 'Zeit', fmt: r => U.fmtTime(r.t) },
        col('Trig', 'Trigger', 0), col('Cycle', 'Cycle', 0), col('IPAP', 'IPAP'), col('EPAP', 'EPAP'), col('PS', 'PS'),
        col('Leak', 'Leck', 0), col('TiVol', 'Vt (ml)', 0), col('MinVol', 'MV'), col('AMV', 'Va'), col('RR', 'AF', 0),
        col('Ti', 'Ti', 2), col('TE', 'Te', 2), col('IE', 'I:E', 2),
      ], rows, { caption: 'Atemzüge' });
    },
    settings(host, st) {
      const M = st.model;
      const fmtItem = i => {
        if (i.kind === 'health' && !st.showPII) return redacted();
        if (i.kind === 'serial') return st.showPII ? i.value : U.maskSerial(i.value);
        return i.value == null ? '' : `${i.kind === 'setting' ? t(i.value) : i.value}${i.unit ? ' ' + i.unit : ''}`;
      };
      const progs = M.settings.programs;
      if (progs.length) {
        host.append(U.el('p', { class: 'hint' }, `${t('{p} ist das aktive Programm.', { p: progs[0].name })} ${progs[1] ? t('{p} enthält den Einstellungsstand vor der letzten Umstellung.', { p: progs[1].name }) : ''} ${t('Nicht zugeordnete Schlüssel werden roh (hexadezimal) gezeigt.')}`));
        const keys = progs[0].items.map(i => i.key);
        const rows = keys.map(k => ({ key: k, items: progs.map(p => p.items.find(i => i.key === k)) }));
        table(host, [
          { key: 'key', label: 'Schlüssel', fmt: r => `#${r.key}` },
          { key: 'label', label: 'Bedeutung', sort: r => r.items[0]?.label || '~', fmt: r => t(r.items[0]?.label || '(unbekannt)') },
          ...progs.map((p, pi) => ({ key: `p${pi}`, label: p.name, noT: true, fmt: r => (r.items[pi] ? (r.items[pi].label ? fmtItem(r.items[pi]) : r.items[pi].raw) : '') })),
          ...progs.map((p, pi) => ({ key: `r${pi}`, label: `${p.name} (${t('roh')})`, noT: true, fmt: r => (r.items[pi]?.kind === 'health' && !st.showPII ? '•••' : r.items[pi]?.raw ?? '') })),
        ], rows, { caption: 'Therapieprogramme' });
      }
      if (M.settings.common) {
        host.append(U.el('h3', {}, t('Allgemeine Geräteeinstellungen')));
        table(host, [
          { key: 'key', label: 'Schlüssel', fmt: i => `#${i.key}` },
          { key: 'label', label: 'Bedeutung', fmt: i => t(i.label || '(unbekannt)') },
          { key: 'value', label: 'Wert', fmt: i => (i.label ? fmtItem(i) : i.raw) },
        ], M.settings.common.items, { caption: 'Allgemeine Einstellungen' });
      }
    },
    history(host, st) {
      const M = st.model;
      for (const c of M.settings.clockChanges) {
        host.append(U.el('p', { class: 'notice warn' }, t('Uhrumstellung am {t:dt}: Geräteuhr von {a:dt} auf {b:dt} gestellt ({d} s).', { t: c.t, a: c.oldWall, b: c.newWall, d: c.deltaS })));
      }
      table(host, [
        { key: 't', label: 'Zeit', fmt: h => U.fmtDateTime(h.t) },
        { key: 'key', label: 'Einstellung' },
        { key: 'oldValue', label: 'Alt', fmt: h => (h.health && !st.showPII ? redacted() : h.oldValue ?? '') },
        { key: 'newValue', label: 'Neu', fmt: h => (h.health && !st.showPII ? redacted() : h.newValue) },
      ], M.settings.history.slice().reverse(), { caption: 'Einstellungsverlauf' });
    },
    device(host, st) {
      table(host, [
        { key: 't', label: 'Zeit', fmt: e => U.fmtDateTime(e.t) },
        { key: 'source', label: 'Quelle' },
        { key: 'type', label: 'Ereignis' },
        { key: 'value', label: 'Wert' },
      ], st.model.deviceEvents.slice().reverse(), { caption: 'Geräteereignisse' });
    },
    errorlog(host, st) {
      const el = st.model.errorLog;
      if (!el) { host.append(U.el('p', { class: 'notice info' }, t('Kein Fehlerprotokoll im Export.'))); return; }
      host.append(U.el('p', { class: 'hint' }, t('Reihenfolge wie im Ringpuffer des Geräts. Sie kann nicht chronologisch sein, wenn die Geräteuhr umgestellt wurde. Sehr alte Einträge stammen vermutlich vom unkonfigurierten Uhrzeit-Startwert.')));
      table(host, [
        { key: 'position', label: '#', num: true, fmt: e => e.position + 1 },
        { key: 't', label: 'Zeit (Gerät)', fmt: e => U.fmtDateTime(e.t) },
        { key: 'module', label: 'Modul' },
        { key: 'message', label: 'Meldung' },
      ], el.entries, { caption: 'Fehlerprotokoll' });
    },
    archive(host, st) { RM.archiveUI.renderImports(host, st.model, table); },
    quality(host, st) {
      const M = st.model;
      const counts = { error: 0, warn: 0, info: 0 };
      for (const w of M.warnings) counts[w.level]++;
      const structOk = M.integrity.filter(i => i.structure === 'ok').length;
      host.append(U.el('div', { class: 'kpis' },
        ...[
          ['Dateien', M.files.total],
          ['Strukturprüfung', `${structOk} / ${M.integrity.length} ok`],
          ['AHI-Selbsttest', M.selfTest?.days ? t('{a} von {b} Tagen', { a: M.selfTest.ok, b: M.selfTest.days }) : '–'],
          ['Hinweise', t('{e} Fehler · {w} Warn. · {i} Info', { e: counts.error, w: counts.warn, i: counts.info })],
        ].map(([l, v]) => U.el('div', { class: 'kpi' }, U.el('div', { class: 'label' }, t(l)), U.el('div', { class: 'value' }, String(v))))));
      host.append(U.el('h3', {}, t('Hinweise beim Import')));
      const lvl = { error: t('Fehler'), warn: t('Warnung'), info: t('Info') };
      table(host, [
        { key: 'level', label: 'Stufe', fmt: w => U.el('span', { class: `badge ${w.level === 'info' ? '' : w.level}` }, lvl[w.level]) },
        { key: 'file', label: 'Datei/Session' },
        { key: 'msg', label: 'Meldung', sort: w => t(w.msg, w.params), fmt: w => t(w.msg, w.params) },
      ], M.warnings, { caption: 'Importhinweise' });
      host.append(U.el('h3', {}, t('Integrität je Datei')));
      host.append(U.el('p', { class: 'hint' }, t('EDF: Größe = Header + Records × Samples × 2. Die EDF-.crc-Werte lassen sich mit keinem bekannten Verfahren nachrechnen und gelten nur als Hinweis. .tgt: CRC32 geprüft.')));
      table(host, [
        { key: 'file', label: 'Datei' },
        { key: 'kind', label: 'Typ' },
        { key: 'size', label: 'Bytes', num: true, fmt: i => i.size.toLocaleString('de-DE') },
        { key: 'structure', label: 'Struktur', fmt: i => U.el('span', { class: `badge ${i.structure === 'ok' ? 'ok' : 'error'}` }, t(i.structure)) },
        { key: 'crc', label: 'CRC', fmt: i => t(i.crc) },
        { key: 'note', label: 'Hinweis', sort: i => noteText(i.note), fmt: i => noteText(i.note) },
      ], M.integrity, { caption: 'Integrität' });
      host.append(U.el('h3', {}, t('Personenbezogene Daten (Fundstellen)')));
      host.append(U.el('p', { class: 'hint' }, t('Die Originaldateien werden nicht verändert. Exporte enthalten Seriennummer und Gesundheitsangaben nur auf ausdrücklichen Wunsch.')));
      const typeLabel = { serial: 'Seriennummer', health: 'Gesundheitsdaten', 'user-text': 'Freitext', patient: 'Patientenfeld', 'device-id': 'Geräte-ID' };
      table(host, [
        { key: 'type', label: 'Art', fmt: p => t(typeLabel[p.type] || p.type) },
        { key: 'file', label: 'Datei' },
        { key: 'offset', label: 'Byte-Offset', num: true, fmt: p => (p.offset == null ? '–' : p.offset) },
        { key: 'length', label: 'Länge', num: true },
        { key: 'note', label: 'Beschreibung', fmt: p => piiNote(p.note, st.showPII) },
      ], M.pii, { caption: 'PII-Fundstellen' });
    },
  };

  RM.views.register(view);
})(typeof globalThis !== 'undefined' ? globalThis : window);
