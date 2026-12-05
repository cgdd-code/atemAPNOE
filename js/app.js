/* SPDX-License-Identifier: Unlicense
 * App-Shell: Import (Button + Drag & Drop, auch ganze Ordner), Tabs aus der View-Registry,
 * Nacht-Navigation, Export-Menü, Theme- und Datenschutz-Schalter, Druck.
 */
(function (g) {
  'use strict';
  const RM = g.RM;
  const U = RM.util;
  const $ = id => document.getElementById(id);
  const t = (s, p) => RM.i18n.t(s, p);

  let activeView = null;

  /* ================================================================ Theme */
  function currentTheme() { return document.documentElement.getAttribute('data-theme') || 'light'; }
  function applyTheme(t) {
    document.documentElement.setAttribute('data-theme', t);
    const b = $('btn-theme');
    b.textContent = t === 'dark' ? '☀' : '☾';
    b.setAttribute('aria-label', RM.i18n.t(t === 'dark' ? 'Helles Design einschalten' : 'Dunkles Design einschalten'));
    b.title = b.getAttribute('aria-label');
  }
  /** vorübergehend helles Theme (für Druck/PDF): Charts werden mit hellen Farben neu aufgebaut */
  async function withLightTheme(fn) {
    const prev = currentTheme();
    if (prev !== 'dark') return fn();
    applyTheme('light');
    RM.bus.emit('state', { state: RM.state.get(), patch: { theme: 'light' } });
    await frames(2);
    try { return await fn(); } finally {
      applyTheme(prev);
      RM.bus.emit('state', { state: RM.state.get(), patch: { theme: prev } });
    }
  }
  const frames = n => new Promise(r => { const step = k => (k ? requestAnimationFrame(() => step(k - 1)) : r()); step(n); });

  /* ================================================================ Import */
  async function filesFromDrop(dt) {
    const items = [...(dt.items || [])];
    const entries = items.map(i => (i.webkitGetAsEntry ? i.webkitGetAsEntry() : null)).filter(Boolean);
    if (!entries.length) return [...dt.files].map(f => ({ path: f.name, file: f }));
    const out = [];
    const readDir = dir => new Promise((res, rej) => {
      const reader = dir.createReader(), all = [];
      const next = () => reader.readEntries(batch => { if (!batch.length) res(all); else { all.push(...batch); next(); } }, rej);
      next();
    });
    const walk = async entry => {
      if (entry.isFile) {
        const file = await new Promise((res, rej) => entry.file(res, rej));
        out.push({ path: entry.fullPath.replace(/^\//, ''), file });
      } else if (entry.isDirectory) {
        for (const e of await readDir(entry)) await walk(e);
      }
    };
    for (const e of entries) await walk(e);
    return out;
  }

  async function runImport(entries) {
    const err = $('import-error');
    err.textContent = '';
    if (!entries.length) return;
    const prog = $('progress'), bar = $('progress-bar'), txt = $('progress-text');
    prog.hidden = false;
    txt.textContent = t('{n} Dateien werden eingelesen …', { n: entries.length });
    try {
      const t0 = performance.now();
      const model = await RM.parser.resmed.load(entries, {
        onProgress: (done, total, label) => { bar.style.width = `${Math.round(done / total * 100)}%`; txt.textContent = t('Einlesen: {l} ({a}/{b})', { l: typeof label === 'object' ? t(label) : label, a: done, b: total }); },
      });
      if (!model.days.size) {
        throw new Error(t('In der Auswahl wurden keine auswertbaren ResMed-Daten gefunden (STR.edf oder DATALOG-Sessions). Bitte den kompletten Ordner der SD-Karte wählen.'));
      }
      const days = [...model.days.values()];
      const lastDetail = days.filter(d => d.sessions.length).pop() || days.filter(d => d.stats.used).pop() || days[days.length - 1];
      const st = RM.state.get();
      RM.state.set({ model, selectedDay: lastDetail.key, excludedSessions: [], view: RM.views.get(st.view) ? st.view : 'daily' });
      const errors = model.warnings.filter(w => w.level === 'error').length;
      txt.textContent = t('Fertig: {s} Sessions, {d} Tage in {ms} ms', { s: model.sessions.length, d: model.days.size, ms: Math.round(performance.now() - t0) }) + (errors ? ` · ${t('{n} Fehler (siehe Daten-Tabelle → Datenprüfung)', { n: errors })}` : '') + '.';
      bar.style.width = '100%';
      setTimeout(() => { prog.hidden = true; }, 2500);
    } catch (e) {
      console.error(e);
      prog.hidden = true;
      err.append(U.el('p', { class: 'notice error' }, t('Import fehlgeschlagen: {m}', { m: e.i18n ? t(e.i18n, e.params) : e.message })));
      if (!RM.state.get().model) showWorkspace(false);
    }
  }

  function setupImport() {
    const inFolder = $('in-folder'), inFiles = $('in-files');
    for (const id of ['btn-folder', 'btn-folder-2']) $(id).addEventListener('click', () => inFolder.click());
    for (const id of ['btn-files', 'btn-files-2']) $(id).addEventListener('click', () => inFiles.click());
    for (const inp of [inFolder, inFiles]) {
      inp.addEventListener('change', () => { runImport(RM.parser.resmed.entriesFromFileList(inp.files)); inp.value = ''; });
    }
    const overlay = $('drop-overlay');
    let depth = 0;
    const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
    window.addEventListener('dragenter', e => { if (!hasFiles(e)) return; e.preventDefault(); depth++; overlay.hidden = false; $('dropzone').classList.add('drag'); });
    window.addEventListener('dragover', e => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
    window.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; overlay.hidden = true; $('dropzone').classList.remove('drag'); } });
    window.addEventListener('drop', async e => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0; overlay.hidden = true; $('dropzone').classList.remove('drag');
      runImport(await filesFromDrop(e.dataTransfer));
    });
  }

  /* ================================================================ Workspace & Tabs */
  function showWorkspace(on) {
    $('empty-state').hidden = on;
    $('workspace').hidden = !on;
    $('day-nav').hidden = !on;
    $('header-actions').hidden = !on;
    $('app-body').classList.toggle('no-data', !on);
  }

  function renderTabs() {
    const st = RM.state.get();
    const tabs = $('tabs');
    tabs.textContent = '';
    const views = RM.views.all();
    views.forEach(v => {
      const sel = st.view === v.id;
      tabs.append(U.el('button', {
        role: 'tab', type: 'button', id: `tab-${v.id}`, 'aria-selected': String(sel), 'aria-controls': 'view-host', tabindex: sel ? '0' : '-1',
        onclick: () => RM.state.set({ view: v.id }),
      }, t(v.title)));
    });
    tabs.onkeydown = e => {
      const i = views.findIndex(v => v.id === RM.state.get().view);
      let n = null;
      if (e.key === 'ArrowRight') n = (i + 1) % views.length;
      if (e.key === 'ArrowLeft') n = (i - 1 + views.length) % views.length;
      if (e.key === 'Home') n = 0;
      if (e.key === 'End') n = views.length - 1;
      if (n == null) return;
      e.preventDefault();
      RM.state.set({ view: views[n].id });
      $(`tab-${views[n].id}`)?.focus();
    };
    $('view-host').setAttribute('aria-labelledby', `tab-${st.view}`);
  }

  function mountView() {
    const st = RM.state.get();
    activeView?.unmount();
    $('view-host').textContent = '';
    activeView = RM.views.get(st.view) || RM.views.all()[0];
    activeView.mount($('view-host'), ctx());
  }
  const ctx = () => ({ state: RM.state.get(), model: RM.state.get().model, bus: RM.bus });

  /* ================================================================ Nacht-Navigation */
  function navDays() { return [...RM.state.get().model.days.values()].filter(d => d.stats.used).map(d => d.key); }
  function stepDay(dir) {
    const st = RM.state.get();
    const keys = navDays();
    let i = keys.indexOf(st.selectedDay);
    if (i < 0) i = keys.findIndex(k => k > st.selectedDay) - (dir > 0 ? 1 : 0);
    const n = keys[Math.max(0, Math.min(keys.length - 1, i + dir))];
    if (n && n !== st.selectedDay) RM.state.set({ selectedDay: n, excludedSessions: [] });
  }
  function renderDayNav() {
    const st = RM.state.get();
    if (!st.model) return;
    const d = st.model.days.get(st.selectedDay);
    const keys = navDays();
    $('prev-day').disabled = !keys.length || st.selectedDay <= keys[0];
    $('next-day').disabled = !keys.length || st.selectedDay >= keys[keys.length - 1];
    const lbl = $('day-label');
    lbl.textContent = '';
    lbl.append(`${U.fmtWeekday(st.selectedDay)} ${U.fmtDayKey(st.selectedDay)}`,
      U.el('small', {}, d?.stats.used ? `${U.fmtHM(d.stats.usageS)} · AHI ${U.fmtNum(d.stats.ahi)}${d.stats.detail ? '' : ` · ${t('nur Tageswerte')}`}` : t('keine Nutzung')));
  }

  /* ================================================================ Export */
  let pendingExport = null;
  const EXPORT_INFO = {
    'oscar-summary': { title: 'OSCAR Summary.csv', desc: 'Eine Zeile je Nutzungstag: Start, Ende, Nutzungszeit, AHI, Ereigniszähler, Druck- und Leckwerte.', privacy: false },
    'oscar-sessions': { title: 'OSCAR Sessions.csv', desc: 'Eine Zeile je Session mit Kennzahlen.', privacy: false },
    'oscar-details': { title: 'OSCAR Details.csv', desc: 'Alle Ereignisse mit Zeitpunkt, Session und Dauer.', privacy: false },
    json: { title: 'Statistik als JSON', desc: 'Normiertes Datenmodell (ohne Wellenformen): Tage, Sessions, Ereignisse, Einstellungen, Hinweise.', privacy: true, breaths: true },
    csv: { title: 'Statistik als CSV', desc: 'Tageswerte für Tabellenkalkulationen (Komma-getrennt, Dezimalpunkt).', privacy: false },
    md: { title: 'Markdown-Bericht', desc: 'Strukturierter Textbericht mit Zusammenfassung, Tageswerten und Einstellungen.', privacy: true },
    pdf: { title: 'PDF-Bericht', desc: 'Kennzahlen, die Diagramme der aktuellen Ansicht, Tageswerte und Einstellungen als A4-PDF.', privacy: true },
  };

  function exportDays(range) {
    const st = RM.state.get();
    const all = [...st.model.days.values()];
    if (range === 'all') return all;
    if (range === 'day') return all.filter(d => d.key === st.selectedDay);
    return RM.views.overviewDays ? RM.views.overviewDays() : all;
  }

  function openExport(kind) {
    closeMenu();
    if (kind === 'print') { doPrint(); return; }
    const info = EXPORT_INFO[kind];
    pendingExport = kind;
    $('export-title').textContent = t(info.title);
    $('export-desc').textContent = t(info.desc);
    $('fs-privacy').hidden = !info.privacy;
    $('lbl-breaths').hidden = !info.breaths;
    const ov = RM.views.overviewDays ? RM.views.overviewDays() : [];
    $('range-overview-label').textContent = ov.length ? `(${U.fmtDayKey(ov[0].key)} – ${U.fmtDayKey(ov[ov.length - 1].key)})` : '';
    const form = $('export-form');
    form.serial.checked = false; form.health.checked = false; form.breaths.checked = false;
    $('export-dialog').showModal();
  }

  async function runExport() {
    const kind = pendingExport, form = $('export-form');
    const opts = { includeSerial: form.serial.checked, includeHealth: form.health.checked, includeBreaths: form.breaths.checked };
    const days = exportDays(form.range.value);
    const st = RM.state.get(), M = st.model;
    if (!days.length) { alert(t('Der gewählte Zeitraum enthält keine Tage.')); return; }
    const stamp = `${days[0].key}_${days[days.length - 1].key}`;
    const base = `${RM.APP.name}_${RM.APP.version}`;
    try {
      if (kind.startsWith('oscar-')) {
        const csv = RM.exporters.oscarCsv.build(M, days, { excluded: [] });
        const part = kind.slice(6);
        U.download(`${base}_OSCAR_${part[0].toUpperCase() + part.slice(1)}_${stamp}.csv`, csv[part], 'text/csv;charset=utf-8');
      } else if (kind === 'json') {
        U.download(`${base}_${t('statistik')}_${stamp}.json`, RM.exporters.stats.toJSON(M, days, opts), 'application/json');
      } else if (kind === 'csv') {
        U.download(`${base}_${t('statistik')}_${stamp}.csv`, RM.exporters.stats.toCsv(M, days), 'text/csv;charset=utf-8');
      } else if (kind === 'md') {
        U.download(`${base}_${t('bericht')}_${stamp}.md`, RM.exporters.stats.toMarkdown(M, days, opts), 'text/markdown;charset=utf-8');
      } else if (kind === 'pdf') {
        if (!g.jspdf) throw new Error(t('jsPDF wurde nicht geladen (vendor/jspdf.umd.min.js fehlt).'));
        const images = await withLightTheme(async () => (activeView?.getChartImages ? activeView.getChartImages() : []));
        const doc = await RM.exporters.pdf.generate({ model: M, days, selectedDay: st.selectedDay, images, viewTitle: t(activeView?.title || ''), ...opts });
        U.download(`${base}_${t('bericht')}_${stamp}.pdf`, doc.output('blob'), 'application/pdf');
      }
    } catch (e) {
      console.error(e);
      alert(t('Export fehlgeschlagen: {m}', { m: e.message }));
    }
  }

  let printPrevTheme = null;
  function beforePrint() {
    if (currentTheme() === 'dark') {
      printPrevTheme = 'dark';
      applyTheme('light');
      RM.bus.emit('state', { state: RM.state.get(), patch: { theme: 'light' } });
    }
  }
  function afterPrint() {
    if (printPrevTheme) {
      applyTheme(printPrevTheme);
      RM.bus.emit('state', { state: RM.state.get(), patch: { theme: printPrevTheme } });
      printPrevTheme = null;
    }
  }
  async function doPrint() {
    beforePrint();
    await frames(2);
    window.print();
  }

  function closeMenu() { $('export-menu').hidden = true; $('btn-export').setAttribute('aria-expanded', 'false'); }
  function setupMenu() {
    const btn = $('btn-export'), menu = $('export-menu');
    const items = () => [...menu.querySelectorAll('[role="menuitem"]')];
    btn.addEventListener('click', () => {
      const open = menu.hidden;
      menu.hidden = !open; btn.setAttribute('aria-expanded', String(open));
      if (open) items()[0].focus();
    });
    menu.addEventListener('keydown', e => {
      const list = items(), i = list.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { list[(i + 1) % list.length].focus(); e.preventDefault(); }
      if (e.key === 'ArrowUp') { list[(i - 1 + list.length) % list.length].focus(); e.preventDefault(); }
      if (e.key === 'Escape') { closeMenu(); btn.focus(); }
    });
    menu.addEventListener('click', e => { const it = e.target.closest('[data-export]'); if (it) openExport(it.dataset.export); });
    document.addEventListener('click', e => { if (!e.target.closest('.menu')) closeMenu(); });
    $('export-dialog').addEventListener('close', () => { if ($('export-dialog').returnValue === 'ok') runExport(); });
  }

  /* ================================================================ Zustand → UI */
  function onState({ state: st, patch }) {
    if ('lang' in patch) {
      RM.i18n.apply(document);
      applyTheme(currentTheme());
      updateHelpLinks();
      if (st.model) { renderTabs(); mountView(); RM.sidebar.render(); }
    } else if ('model' in patch) {
      showWorkspace(!!st.model);
      if (st.model) { renderTabs(); mountView(); RM.sidebar.render(); }
    } else if ('view' in patch && st.model) {
      renderTabs(); mountView();
    } else if (activeView && st.model) {
      activeView.update(ctx(), patch);
    }
    if ('sidebarCollapsed' in patch || 'model' in patch) $('app-body').classList.toggle('sidebar-collapsed', st.sidebarCollapsed);
    if ('showPII' in patch) $('btn-pii').setAttribute('aria-pressed', String(st.showPII));
    if ('lang' in patch) syncLangBtn();
    if (st.model) renderDayNav();
  }

  /* ================================================================ Sprache, Hilfe, Über */
  function syncLangBtn() {
    for (const b of document.querySelectorAll('[data-lang]')) b.setAttribute('aria-pressed', String(b.dataset.lang === RM.i18n.lang));
  }
  function helpUrl() { return `help/${RM.i18n.lang}.html`; }
  function updateHelpLinks() { for (const a of document.querySelectorAll('[data-help-link]')) a.href = helpUrl() + (a.dataset.helpLink || ''); }
  function setupAbout() {
    const A = RM.APP;
    for (const el of document.querySelectorAll('[data-app-version]')) el.textContent = `${A.name} ${A.version}`;
    for (const a of document.querySelectorAll('[data-app-repo]')) { a.href = A.repo; a.textContent = A.repo.replace(/^https:\/\//, ''); }
    $('btn-about').addEventListener('click', () => $('about-dialog').showModal());
  }

  function init() {
    RM.i18n.setLang(RM.state.get().lang);
    RM.i18n.apply(document);
    setupAbout();
    updateHelpLinks();
    syncLangBtn();
    for (const b of document.querySelectorAll('[data-lang]')) b.addEventListener('click', () => RM.state.set({ lang: b.dataset.lang }));
    applyTheme(currentTheme());
    RM.sidebar.init($('sidebar'));
    RM.bus.on('state', onState);
    setupImport();
    setupMenu();
    $('prev-day').addEventListener('click', () => stepDay(-1));
    $('next-day').addEventListener('click', () => stepDay(1));
    $('btn-theme').addEventListener('click', () => {
      const t = currentTheme() === 'dark' ? 'light' : 'dark';
      applyTheme(t);
      RM.state.set({ theme: t });
    });
    $('btn-pii').addEventListener('click', () => RM.state.set({ showPII: !RM.state.get().showPII }));
    window.addEventListener('beforeprint', beforePrint);
    window.addEventListener('afterprint', afterPrint);
    document.addEventListener('keydown', e => {
      if (!RM.state.get().model || e.target.closest('input, select, textarea, dialog')) return;
      if (e.key === 'PageUp') { stepDay(-1); e.preventDefault(); }
      if (e.key === 'PageDown') { stepDay(1); e.preventDefault(); }
    });
    // Systemwechsel hell/dunkel übernehmen, solange kein Theme gewählt wurde
    matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', ev => {
      if (RM.state.get().theme) return;
      applyTheme(ev.matches ? 'dark' : 'light');
      RM.bus.emit('state', { state: RM.state.get(), patch: { theme: currentTheme() } });
    });
  }

  RM.app = { runImport, withLightTheme };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof globalThis !== 'undefined' ? globalThis : window);
