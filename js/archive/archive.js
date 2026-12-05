/* SPDX-License-Identifier: Unlicense
 * Geräte-Archiv: Export analysieren (Fingerabdruck + Vergleich), nach Bestätigung speichern,
 * Archiv eines Geräts als „virtuelle SD-Karte“ öffnen, verwalten (umbenennen, löschen, Entscheidungen ändern).
 * Speicher: IndexedDB (store-idb.js); Rückfall: Arbeitsspeicher (store-mem.js).
 */
(function (g) {
  'use strict';
  const RM = g.RM;
  const A = RM.archive = RM.archive || {};
  let store = null;
  A.status = { available: false, enabled: false, kind: null };

  /** Speicher wählen. options.store: eigener Speicher (Tests) */
  async function init({ store: custom } = {}) {
    if (custom) store = custom;
    else {
      store = A.createIdbStore();
      if (!(await store.init())) { store = A.createMemStore(); await store.init(); A.status.available = false; }
      else A.status.available = true;
    }
    if (custom) { await store.init(); A.status.available = true; }
    A.status.kind = store.kind;
    A.status.enabled = !!(await store.getMeta('enabled'));
    return A.status;
  }
  async function enable(on = true) {
    await store.setMeta('enabled', !!on);
    A.status.enabled = !!on;
    // Dauerhaften Speicher erbitten. Firefox fragt dafür per Popup nach – nicht darauf warten.
    try { if (on && g.navigator?.storage?.persist) g.navigator.storage.persist().catch(() => {}); } catch { /* egal */ }
    return A.status;
  }

  // ------------------------------------------------------------------ Analyse
  async function hashEntries(entries, onProgress = () => {}) {
    let i = 0;
    for (const e of entries) {
      if (!e.sha) e.sha = await A.sha256(await e.file.arrayBuffer());
      onProgress(++i, entries.length);
    }
    return entries;
  }

  /** entries: Dateien eines Exports, M: dessen geparstes Modell */
  async function analyze(entries, M, { onProgress, sourceName = '' } = {}) {
    await hashEntries(entries, onProgress);
    const fp = A.fingerprint(M, entries);
    const id = fp.identity;
    const key = id.serial && id.product ? await A.machineKeyOf(id) : null;
    const machines = await store.listMachines();
    const machine = key ? machines.find(m => m.key === key) || null : null;
    const twin = !machine && id.serial ? machines.find(m => m.serial === id.serial) : null;
    const machineConflict = twin ? { label: twin.label, a: `${twin.product} ${twin.model}`, b: `${id.product} ${id.model}` } : null;
    const st = machine ? A.fold(await store.listImports(key)) : null;
    const report = A.compare(st, fp, { machineConflict });
    return { entries, fp, key, machine, st, report, sourceName: sourceName || fp.prefix.replace(/\/$/, '') || '' };
  }

  function reportSummary(R) {
    const n = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.length]));
    return {
      verdict: R.verdict, period: R.period, gapDays: R.gapDays, overlap: R.overlap, newFiles: R.newFiles, newBytes: R.newBytes,
      days: n(R.days), sessions: n(R.sessions), notes: R.notes, confirm: R.confirm, blocking: R.blocking,
      conflicts: [...R.days.conflict.map(c => ({ kind: 'day', ...c })), ...R.sessions.conflict.map(c => ({ kind: 'session', ...c }))],
    };
  }

  async function storedBlob(file) {
    const raw = file instanceof g.Blob ? file : new g.Blob([await file.arrayBuffer()]);
    if (A.canGzip() && raw.size > 512) {
      const gz = await A.gzip(raw);
      if (gz.size < raw.size * 0.9) return { blob: gz, gz: true, size: raw.size, stored: gz.size };
    }
    return { blob: raw, gz: false, size: raw.size, stored: raw.size };
  }

  /**
   * Speichert einen analysierten Export. decisions: { 'day:…'|'session:…': 'keep'|'new' }.
   * Wirft, wenn der Import blockiert ist oder Widersprüche unentschieden sind.
   */
  async function commit(an, decisions = {}, { label = null, importedAt = null, blobSource = null } = {}) {
    const R = an.report;
    if (R.verdict === 'blocked') throw new Error('Import blockiert');
    const resolution = A.resolve(R, decisions);
    if (!resolution) throw new Error('Widersprüche sind noch nicht entschieden');
    const now = new Date().toISOString();
    const id = an.fp.identity;
    const machine = an.machine ? { ...an.machine } : {
      key: an.key, serial: id.serial, product: id.product, model: id.model, fgt: id.fgt, mid: id.mid, vid: id.vid,
      label: label || `${(id.product || '').replace(/_/g, ' ')} …${String(id.serial).slice(-4)}`, created: now, lastBackup: null,
    };
    if (label && an.machine) machine.label = label;
    const prev = an.machine ? await store.listImports(machine.key) : [];
    const seq = prev.reduce((a, i) => Math.max(a, i.seq), 0) + 1;
    const files = an.fp.files.filter(f => !f.broken).map(({ path, sha, size, kind }) => ({ path, sha, size, kind }));
    const importRec = {
      id: `${machine.key}-${seq}-${Date.now().toString(36)}`, machineKey: machine.key, seq, importedAt: importedAt || now,
      sourceName: an.sourceName, appVersion: RM.APP.version, parserVersion: RM.parser.resmed.PARSER_VERSION,
      fp: an.fp, files, report: reportSummary(R), resolution, decisions, duplicate: R.verdict === 'duplicate',
    };
    const shas = [...new Set(files.map(f => f.sha))];
    const missing = new Set(await store.missingBlobs(shas));
    const newBlobs = [];
    const bySha = new Map(an.entries.map(e => [e.sha, e.file]));
    for (const sha of missing) {
      const f = blobSource ? await blobSource(sha) : bySha.get(sha);
      if (!f) throw new Error(`Datei ${sha.slice(0, 12)} fehlt`);
      newBlobs.push({ sha, ...(await storedBlob(f)) });
    }
    machine.updated = now; machine.lastImport = now;
    await store.commit({ machine, importRec, newBlobs });
    return { machine, importRec, newBlobs: newBlobs.length };
  }

  // ------------------------------------------------------------------ Öffnen (virtuelle Karte)
  /** Datei-Ersatz, der den Inhalt erst bei Bedarf aus dem Speicher lädt (und ggf. entpackt) */
  function lazyFile(sha, size, name) {
    let p = null;
    const get = () => (p = p || (async () => {
      const r = await store.getBlob(sha);
      if (!r) throw new Error(`Archivdatei fehlt: ${name}`);
      return r.gz ? A.gunzip(r.blob) : r.blob;
    })());
    const part = (a, b) => ({ size: Math.max(0, Math.min(b ?? size, size) - (a || 0)), arrayBuffer: async () => (await get()).slice(a, b).arrayBuffer() });
    return { name, size, slice: (a = 0, b = size) => part(a, b), arrayBuffer: async () => (await get()).arrayBuffer(), _sha: sha };
  }

  function buildEntries(imports, st) {
    const out = [];
    const live = imports.filter(i => !i.duplicate);
    for (const imp of live) {
      const src = { importId: imp.id, rank: imp.fp.exportEnd, seq: imp.seq };
      for (const f of imp.files) {
        if (f.path.startsWith('DATALOG/')) continue;
        out.push({ path: `imports/${imp.seq}/${f.path}`, file: lazyFile(f.sha, f.size, f.path.split('/').pop()), src });
      }
    }
    const byId = new Map(imports.map(i => [i.id, i]));
    for (const [sid, s] of st.sessions) {
      const imp = byId.get(s.importId);
      const src = { importId: imp.id, rank: imp.fp.exportEnd, seq: imp.seq };
      for (const f of imp.files) {
        const base = f.path.split('/').pop();
        if (f.path.startsWith('DATALOG/') && base.startsWith(`${sid}_`)) out.push({ path: f.path, file: lazyFile(f.sha, f.size, base), src });
      }
    }
    return out;
  }

  async function open(machineKey, { onProgress } = {}) {
    const machine = await store.getMachine(machineKey);
    if (!machine) throw new Error('Gerät nicht im Archiv');
    const imports = await store.listImports(machineKey);
    const st = A.fold(imports);
    const strChoice = Object.fromEntries([...st.days].map(([k, d]) => [k, d.importId]));
    const M = await RM.parser.resmed.load(buildEntries(imports, st), { onProgress, strChoice });
    const bySeq = new Map(imports.map(i => [i.id, i]));
    M.archive = {
      machine, imports: imports.map(i => ({ id: i.id, seq: i.seq, importedAt: i.importedAt, sourceName: i.sourceName, report: i.report, decisions: i.decisions, duplicate: i.duplicate, period: { from: i.fp.firstDay, to: i.fp.lastDay } })),
      daySource: Object.fromEntries([...st.days].map(([k, d]) => [k, bySeq.get(d.importId)?.seq ?? null])),
      sessionSource: Object.fromEntries([...st.sessions].map(([k, s]) => [k, bySeq.get(s.importId)?.seq ?? null])),
    };
    return M;
  }

  // ------------------------------------------------------------------ Verwaltung
  async function listMachines() {
    const out = [];
    for (const m of await store.listMachines()) {
      const imports = await store.listImports(m.key);
      const st = A.fold(imports);
      const used = [...st.days.values()].filter(d => d.mask > 0).length;
      const nights = new Set([...st.sessions.values()].map(s => s.day)).size;
      const shas = [...new Set(imports.flatMap(i => i.files.map(f => f.sha)))];
      out.push({ ...m, imports: imports.length, days: st.days.size, usedDays: used, sessions: st.sessions.size, detailNights: nights,
        period: { from: st.firstDay, to: st.lastDay }, stored: await store.blobSize(shas),
        backupDue: !m.lastBackup || (m.lastImport && m.lastImport > m.lastBackup) });
    }
    return out.sort((a, b) => String(a.label).localeCompare(String(b.label)));
  }
  async function rename(key, label) { const m = await store.getMachine(key); m.label = label; await store.putMachine(m); }
  async function remove(key) { await store.deleteMachine(key); }
  /** Entscheidung eines früheren Imports ändern (umkehrbar) */
  async function setDecision(machineKey, importId, kind, key, value) {
    const imp = (await store.listImports(machineKey)).find(i => i.id === importId);
    if (!imp) throw new Error('Import nicht gefunden');
    imp.decisions = { ...(imp.decisions || {}), [`${kind}:${key}`]: value };
    imp.resolution[kind === 'day' ? 'days' : 'sessions'][key] = value;
    await store.putImport(imp);
  }
  async function markBackup(key) { const m = await store.getMachine(key); m.lastBackup = new Date().toISOString(); await store.putMachine(m); }

  Object.assign(A, {
    init, enable, analyze, commit, open, listMachines, rename, remove, setDecision, markBackup, hashEntries, buildEntries,
    getStore: () => store, reportSummary,
  });
})(typeof globalThis !== 'undefined' ? globalThis : window);
