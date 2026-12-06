/* SPDX-License-Identifier: Unlicense
 * Oberfläche des Geräte-Archivs: Geräteliste (Startseite und Verwaltungsdialog), Vorschau-Dialog mit Prüfbericht
 * vor dem Übernehmen eines Exports, Importverlauf mit umkehrbaren Entscheidungen (Daten-Tabelle).
 */
(function (g) {
  'use strict';
  const RM = g.RM;
  const U = RM.util;
  const A = RM.archive;
  const t = (s, p) => RM.i18n.t(s, p);
  const $ = id => document.getElementById(id);
  const AUI = RM.archiveUI = {};

  const fmtBytes = n => (n == null ? '–' : n >= 1e9 ? `${U.fmtNum(n / 1e9, 2)} GB` : n >= 1e6 ? `${U.fmtNum(n / 1e6, 1)} MB` : `${U.fmtNum(n / 1e3, 0)} kB`);
  const fmtIso = iso => (iso ? `${U.fmtDate(Date.parse(iso) - new Date(iso).getTimezoneOffset() * 60000)} ${new Date(iso).toTimeString().slice(0, 5)}` : '–');
  const period = p => (p?.from ? `${U.fmtDayKey(p.from)} – ${U.fmtDayKey(p.to)}` : '–');
  const msgText = m => t(m.msg, m.params);
  const act = () => RM.appActions;

  // ------------------------------------------------------------------ Geräteliste
  async function renderHome(host, { compact = false } = {}) {
    const S = A.status;
    if (!S.kind) return; // Speicher noch nicht initialisiert
    host.textContent = '';
    host.append(U.el('h2', {}, t('Geräte-Archiv')));
    if (!S.available) {
      host.append(U.el('p', { class: 'notice warn' }, t('Dieser Browser stellt für lokal geöffnete Seiten (file://) keinen dauerhaften Speicher bereit. Daten lassen sich nur ansehen; nutzen Sie für ein Archiv Chrome, Edge oder Firefox.')));
      return;
    }
    if (!S.enabled) {
      host.append(
        U.el('p', {}, t('Das Archiv bewahrt Ihre Daten dauerhaft in diesem Browser auf – je Gerät getrennt. Jeder neue Export von der SD-Karte ergänzt es; auch Nächte, die das Gerät längst gelöscht hat, bleiben erhalten.')),
        U.el('p', { class: 'notice info' }, /\bElectron\//.test(g.navigator.userAgent)
          ? t('Gesundheitsdaten: Das Archiv liegt unverschlüsselt im Anwendungsprofil auf diesem Rechner. Wer Zugang zu Ihrem Benutzerkonto hat, kann es lesen. Es wird nichts übertragen.')
          : t('Gesundheitsdaten: Das Archiv liegt unverschlüsselt im Profil dieses Browsers auf diesem Rechner. Wer Zugang zu Ihrem Benutzerkonto hat, kann es lesen. Im Chrome teilen sich alle lokal geöffneten Seiten diesen Speicher. Es wird nichts übertragen.')),
        U.el('button', { class: 'btn primary', type: 'button', id: 'btn-archive-enable', onclick: async () => { await A.enable(true); await AUI.refresh(); } }, t('Archiv aktivieren')));
      return;
    }
    const list = await A.listMachines();
    const est = await A.getStore().estimate();
    host.append(U.el('p', { class: 'hint' }, t('{n} Gerät(e) · belegt: {u}', { n: list.length, u: fmtBytes(est.usage) }),
      est.quota ? ` · ${t('verfügbar: {q}', { q: fmtBytes(est.quota) })}` : ''));
    if (!list.length) host.append(U.el('p', {}, t('Noch keine Geräte archiviert. Wählen Sie einen Ordner der SD-Karte – nach der Prüfung können Sie ihn ins Archiv übernehmen.')));
    const show = RM.state.get().showPII;
    for (const m of list) {
      const card = U.el('div', { class: 'machine-card' });
      card.append(
        U.el('div', { class: 'machine-head' }, U.el('strong', {}, m.label), U.el('span', { class: 'hint' }, ` ${String(m.product || '').replace(/_/g, ' ')} · ${t('SN')} ${show ? m.serial : U.maskSerial(m.serial)}`)),
        U.el('div', { class: 'machine-facts' },
          ...[[t('Zeitraum'), period(m.period)], [t('Tage mit Nutzung'), m.usedDays], [t('Nächte mit Detaildaten'), m.detailNights], [t('Importe'), m.imports], [t('Speicher'), fmtBytes(m.stored)], [t('Letzter Import'), fmtIso(m.lastImport)]]
            .map(([l, v]) => U.el('span', {}, U.el('span', { class: 'hint' }, `${l}: `), String(v)))));
      if (m.backupDue) card.append(U.el('p', { class: 'notice warn small-print' }, m.lastBackup ? t('Seit der letzten Sicherung ({d}) wurden Daten ergänzt.', { d: fmtIso(m.lastBackup) }) : t('Von diesem Gerät gibt es noch keine Sicherungsdatei. Speichern Sie eine, damit das Archiv das Löschen der Browserdaten übersteht.')));
      const actions = U.el('div', { class: 'actions' },
        U.el('button', { class: 'btn primary small', type: 'button', onclick: () => act().openMachine(m.key) }, t('Öffnen')),
        U.el('button', { class: 'btn small', type: 'button', onclick: () => saveBackup(m) }, t('Sicherung speichern')),
        U.el('button', { class: 'btn small', type: 'button', onclick: async () => { const l = g.prompt(t('Neuer Name für das Gerät:'), m.label); if (l && l.trim()) { await A.rename(m.key, l.trim()); AUI.refresh(); } } }, t('Umbenennen')),
        U.el('button', { class: 'btn small danger', type: 'button', onclick: () => removeMachine(m) }, t('Löschen')));
      card.append(actions);
      host.append(card);
    }
    {
      const inp = U.el('input', { type: 'file', accept: '.atemapnoe,.zip', hidden: true, onchange: async () => { const f = inp.files[0]; inp.value = ''; if (f) await restoreBackup(f); } });
      host.append(U.el('div', { class: 'actions' },
        U.el('button', { class: 'btn small', type: 'button', onclick: () => inp.click() }, t('Sicherung wiederherstellen …')), inp));
    }
  }

  async function saveBackup(m) {
    if (!g.confirm(t('Die Sicherungsdatei enthält alle Gesundheitsdaten und die Seriennummer dieses Geräts. Bewahren Sie sie sicher auf und geben Sie sie nicht unbedacht weiter. Fortfahren?'))) return;
    const status = act().status;
    status(t('Sicherung wird erstellt …'));
    try {
      const { blob } = await A.backup(m.key);
      const stamp = new Date().toISOString().slice(0, 10);
      U.download(`${RM.APP.name}_${m.label.replace(/[^\w.-]+/g, '_')}_${stamp}.atemapnoe`, blob, 'application/zip');
      status(t('Sicherung gespeichert ({s}).', { s: fmtBytes(blob.size) }), true);
      AUI.refresh();
    } catch (e) { console.error(e); status(t('Sicherung fehlgeschlagen: {m}', { m: e.message }), true); }
  }
  async function restoreBackup(file) {
    const status = act().status;
    status(t('Sicherung wird eingelesen …'));
    try {
      const r = await A.restore(file);
      status(t('Wiederhergestellt: {a} Import(e) übernommen, {s} bereits vorhanden, {c} Widerspruch/Widersprüche (Archivstand behalten).', { a: r.added, s: r.skipped, c: r.conflicts }), true);
      AUI.refresh();
    } catch (e) { console.error(e); status(t('Wiederherstellung fehlgeschlagen: {m}', { m: e.message }), true); }
  }
  async function removeMachine(m) {
    const typed = g.prompt(t('Das Archiv von „{l}“ wird mit allen Daten unwiderruflich gelöscht. Zur Bestätigung den Namen eingeben:', { l: m.label }));
    if (typed == null) return;
    if (typed.trim() !== m.label) { g.alert(t('Der Name stimmt nicht überein – nichts gelöscht.')); return; }
    await A.remove(m.key);
    if (RM.state.get().model?.archive?.machine.key === m.key) act().closeModel();
    AUI.refresh();
  }

  AUI.refresh = async () => {
    const home = $('archive-home');
    if (home) await renderHome(home, { compact: true });
    const dlg = $('archive-manager');
    if (dlg?.open) await renderHome($('archive-manager-body'));
    act()?.updateArchiveBadge?.();
  };
  AUI.openManager = async () => {
    await renderHome($('archive-manager-body'));
    $('archive-manager').showModal();
  };

  // ------------------------------------------------------------------ Vorschau-Dialog
  const VERDICT = {
    'new-machine': ['info', 'Neues Gerät'],
    extends: ['ok', 'Der Export ergänzt das Archiv eindeutig.'],
    duplicate: ['info', 'Dieser Export ist bereits vollständig im Archiv enthalten.'],
    'no-overlap': ['warn', 'Der Export schließt nicht an das Archiv an.'],
    conflicts: ['error', 'Abweichungen zum Archiv – bitte entscheiden.'],
    blocked: ['error', 'Der Export kann nicht ins Archiv übernommen werden.'],
  };
  const FIELD = { mask: 'Nutzungsdauer', ahi: 'AHI', ai: 'AI', iv: 'Nutzungszeiten', raw: 'Rohwerte', start: 'Startzeit', BRF: 'BRF', BRP: 'BRP', EVE: 'EVE', BBB: 'BBB', SAD: 'SAD' };

  /** zeigt den Prüfbericht; Ergebnis: { action: 'commit'|'open'|'view'|'cancel', decisions, label } */
  AUI.preview = an => new Promise(resolve => {
    const R = an.report;
    const dlg = $('archive-dialog');
    const body = $('archive-dialog-body');
    body.textContent = '';
    const decisions = {};
    const id = an.fp.identity;
    const show = RM.state.get().showPII;
    const [cls, head] = VERDICT[R.verdict];
    body.append(U.el('h2', { id: 'archive-dialog-title' }, t('Import prüfen')));
    body.append(U.el('dl', { class: 'kv' },
      U.el('dt', {}, t('Gerät')), U.el('dd', {}, `${String(id.product || '–').replace(/_/g, ' ')} (${id.model || '–'}) · ${t('SN')} ${show ? id.serial : U.maskSerial(id.serial)}`),
      U.el('dt', {}, t('Archiv')), U.el('dd', {}, an.machine ? an.machine.label : t('noch nicht vorhanden')),
      U.el('dt', {}, t('Zeitraum des Exports')), U.el('dd', {}, period(R.period)),
      U.el('dt', {}, t('Neue Daten')), U.el('dd', {}, t('{f} Datei(en), {b}', { f: R.newFiles, b: fmtBytes(R.newBytes) }))));
    body.append(U.el('p', { class: `notice ${cls === 'ok' ? 'info' : cls}` }, U.el('strong', {}, t(head))));

    const row = (label, o) => U.el('tr', {}, U.el('th', { scope: 'row' }, t(label)),
      ...['added', 'same', 'extended', 'older'].map(k => U.el('td', { class: 'num' }, String(o[k].length))), U.el('td', { class: 'num' }, String(o.conflict.length)));
    body.append(U.el('table', { class: 'data compact' },
      U.el('thead', {}, U.el('tr', {}, U.el('th', {}, ''), ...['neu', 'identisch (bestätigt)', 'vervollständigt', 'im Archiv vollständiger', 'Widerspruch'].map(h => U.el('th', { scope: 'col', class: 'num' }, t(h))))),
      U.el('tbody', {}, row('Tage (Tageswerte)', R.days), row('Sessions (Detaildaten)', R.sessions))));

    if (R.blocking.length) body.append(U.el('ul', { class: 'notice error' }, ...R.blocking.map(m => U.el('li', {}, msgText(m)))));
    if (R.notes.length) body.append(U.el('ul', { class: 'hint' }, ...R.notes.map(m => U.el('li', {}, msgText(m)))));

    const okBtn = U.el('button', { class: 'btn primary', type: 'button', id: 'archive-commit' });
    const checks = [];
    const update = () => {
      const conflictsOpen = [...R.days.conflict.map(c => `day:${c.key}`), ...R.sessions.conflict.map(c => `session:${c.key}`)].some(k => !decisions[k]);
      okBtn.disabled = !!R.blocking.length || conflictsOpen || checks.some(c => !c.checked);
    };
    if (R.confirm.length) {
      const fs = U.el('fieldset', {}, U.el('legend', {}, t('Bitte bestätigen')));
      for (const c of R.confirm) {
        const cb = U.el('input', { type: 'checkbox', onchange: update });
        checks.push(cb);
        fs.append(U.el('label', { class: 'check' }, cb, ' ', msgText(c)));
      }
      body.append(fs);
    }
    const conflicts = [...R.days.conflict.map(c => ({ kind: 'day', ...c })), ...R.sessions.conflict.map(c => ({ kind: 'session', ...c }))];
    if (conflicts.length) {
      body.append(U.el('h3', {}, t('Widersprüche ({n})', { n: conflicts.length })),
        U.el('p', { class: 'hint' }, t('Beide Fassungen werden gespeichert. Ihre Wahl bestimmt, welche angezeigt wird, und lässt sich später in der Daten-Tabelle (Archiv / Importe) ändern.')));
      const all = v => () => { for (const c of conflicts) decisions[`${c.kind}:${c.key}`] = v; body.querySelectorAll('input[data-conflict]').forEach(r => { r.checked = r.value === v; }); update(); };
      body.append(U.el('div', { class: 'actions' },
        U.el('button', { class: 'btn small', type: 'button', onclick: all('keep') }, t('Alle: Archiv behalten')),
        U.el('button', { class: 'btn small', type: 'button', onclick: all('new') }, t('Alle: neuen Stand verwenden'))));
      const tb = U.el('tbody');
      for (const c of conflicts) {
        const name = `cf-${c.kind}-${c.key}`;
        const radio = v => U.el('input', { type: 'radio', name, value: v, 'data-conflict': '1', onchange: () => { decisions[`${c.kind}:${c.key}`] = v; update(); } });
        const detail = c.old ? `${t('Nutzung')} ${c.old.mask} → ${c.nu.mask} min · AHI ${U.fmtNum(c.old.ahi)} → ${U.fmtNum(c.nu.ahi)}` : '';
        tb.append(U.el('tr', {},
          U.el('td', {}, c.kind === 'day' ? U.fmtDayKey(c.key) : `${t('Session')} ${c.key}`),
          U.el('td', {}, c.fields.map(f => t(FIELD[f] || f)).join(', '), detail ? U.el('div', { class: 'hint' }, detail) : null),
          U.el('td', {}, U.el('label', {}, radio('keep'), ' ', t('Archiv behalten'))),
          U.el('td', {}, U.el('label', {}, radio('new'), ' ', t('Neuen Stand verwenden')))));
      }
      body.append(U.el('div', { class: 'table-wrap' }, U.el('table', { class: 'data compact' },
        U.el('thead', {}, U.el('tr', {}, ...['Eintrag', 'Abweichung', '', ''].map(h => U.el('th', { scope: 'col' }, h ? t(h) : '')))), tb)));
    }

    let labelInput = null;
    if (R.verdict === 'new-machine') {
      labelInput = U.el('input', { type: 'text', value: `${String(id.product || '').replace(/_/g, ' ')} …${String(id.serial || '').slice(-4)}`, maxlength: '60' });
      body.append(U.el('label', { class: 'field' }, t('Name des Geräts im Archiv'), labelInput));
    }

    const finish = r => { dlg.close(); resolve(r); };
    okBtn.textContent = t(R.verdict === 'new-machine' ? 'Archiv anlegen und übernehmen' : 'Ins Archiv übernehmen');
    okBtn.addEventListener('click', () => finish({ action: 'commit', decisions, label: labelInput?.value.trim() || null }));
    const buttons = [U.el('button', { class: 'btn', type: 'button', onclick: () => finish({ action: 'cancel' }) }, t('Abbrechen')),
      U.el('button', { class: 'btn', type: 'button', id: 'archive-view-only', onclick: () => finish({ action: 'view' }) }, t('Nur ansehen (nicht speichern)'))];
    if (R.verdict === 'duplicate') buttons.push(U.el('button', { class: 'btn primary', type: 'button', id: 'archive-open', onclick: () => finish({ action: 'open' }) }, t('Archiv öffnen')));
    else if (R.verdict !== 'blocked') buttons.push(okBtn);
    body.append(U.el('div', { class: 'dialog-actions' }, ...buttons));
    update();
    dlg.onclose = () => resolve({ action: 'cancel' });
    dlg.showModal();
  });

  // ------------------------------------------------------------------ Importverlauf (Daten-Tabelle)
  AUI.renderImports = (host, M, table) => {
    const ar = M.archive;
    host.append(U.el('p', {}, t('Archiv „{l}“: {n} Import(e). Jeder Tag und jede Session stammt aus genau einem Import (Spalte „Quelle“ in den Tabellen).', { l: ar.machine.label, n: ar.imports.length })));
    const verdict = v => t({ 'new-machine': 'erster Import', extends: 'ergänzt', duplicate: 'bereits enthalten', 'no-overlap': 'ohne Überschneidung', conflicts: 'mit Widersprüchen', blocked: 'blockiert' }[v] || v);
    table(host, [
      { key: 'seq', label: 'Nr.', num: true, fmt: i => `#${i.seq}` },
      { key: 'importedAt', label: 'Importiert', fmt: i => fmtIso(i.importedAt) },
      { key: 'sourceName', label: 'Quelle', noT: false },
      { key: 'period', label: 'Zeitraum', fmt: i => period(i.period) },
      { key: 'verdict', label: 'Ergebnis', fmt: i => verdict(i.report.verdict) },
      { key: 'dn', label: 'Tage neu', num: true, fmt: i => i.report.days.added },
      { key: 'ds', label: 'Tage bestätigt', num: true, fmt: i => i.report.days.same },
      { key: 'de', label: 'vervollständigt', num: true, fmt: i => i.report.days.extended + i.report.sessions.extended },
      { key: 'sn', label: 'Sessions neu', num: true, fmt: i => i.report.sessions.added },
      { key: 'cf', label: 'Widersprüche', num: true, fmt: i => i.report.conflicts.length },
    ], ar.imports.slice().reverse(), { caption: 'Importverlauf' });
    const conflicts = ar.imports.flatMap(i => i.report.conflicts.map(c => ({ imp: i, ...c })));
    if (!conflicts.length) return;
    host.append(U.el('h3', {}, t('Widersprüche und Entscheidungen')));
    table(host, [
      { key: 'key', label: 'Eintrag', fmt: c => (c.kind === 'day' ? U.fmtDayKey(c.key) : `${t('Session')} ${c.key}`) },
      { key: 'imp', label: 'Import', fmt: c => `#${c.imp.seq}` },
      { key: 'fields', label: 'Abweichung', fmt: c => c.fields.map(f => t(FIELD[f] || f)).join(', ') },
      { key: 'dec', label: 'Angezeigt wird', fmt: c => {
        const cur = c.imp.decisions?.[`${c.kind}:${c.key}`] || 'keep';
        const other = cur === 'keep' ? 'new' : 'keep';
        return U.el('span', {}, t(cur === 'keep' ? 'Archivstand' : 'Stand aus diesem Import'), ' ',
          U.el('button', { class: 'btn small', type: 'button', onclick: async () => { await A.setDecision(ar.machine.key, c.imp.id, c.kind, c.key, other); act().openMachine(ar.machine.key, { keepDay: true }); } },
            t(other === 'keep' ? 'Archivstand anzeigen' : 'Stand aus diesem Import anzeigen')));
      } },
    ], conflicts, { caption: 'Widersprüche' });
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
