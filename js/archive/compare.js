/* SPDX-License-Identifier: Unlicense
 * Archiv-Kern (ohne DOM, ohne Speicher): Fingerabdruck eines Exports, Zustand eines Geräte-Archivs aus
 * seinen Importen, Vergleich „neuer Export ↔ Archiv“ und Auflösung von Abweichungen.
 *
 * Grundsatz: Ein Export ergänzt das Archiv nur dann eindeutig, wenn
 *   – die Geräteidentität im Export widerspruchsfrei ist und zum Archiv passt,
 *   – sich Export und Archiv überschneiden (mindestens ein identischer Tag oder eine identische Session) und
 *   – keine unerklärten Abweichungen vorliegen.
 * Erklärbare Abweichungen: ein beim älteren Export noch laufender Tag bzw. eine unvollständige Session wird
 * durch den vollständigeren Stand ersetzt. Alles andere ist ein Widerspruch und braucht eine Entscheidung.
 */
(function (g) {
  'use strict';
  const RM = g.RM;
  const A = RM.archive = RM.archive || {};
  const DAY_MS = 86400000;
  const SESSION_TYPES = ['BRF', 'BRP', 'EVE', 'BBB', 'SAD'];

  // ------------------------------------------------------------------ Identität
  function identityOf(M) {
    const d = M.device;
    const issues = [...(d.identityIssues || [])];
    if (!d.serial) issues.push('no-serial');
    if (!d.product) issues.push('no-product');
    return { serial: d.serial || null, product: d.product || null, model: d.model || null, fgt: d.formatGeneration || null, mid: d.machineId ?? null, vid: d.versionId ?? null, issues };
  }
  async function machineKeyOf(id) { return (await A.sha256(`${id.product}|${id.model}|${id.serial}`)).slice(0, 16); }

  // ------------------------------------------------------------------ Fingerabdruck eines Exports
  /** gemeinsamer Ordner aller Pfade (z. B. "SD-Karte/") – wird für logische Pfade entfernt */
  function commonDir(paths) {
    const parts = paths.map(p => p.replace(/\\/g, '/').split('/').slice(0, -1));
    if (!parts.length) return '';
    let pre = parts[0];
    for (const p of parts) { let i = 0; while (i < pre.length && i < p.length && pre[i] === p[i]) i++; pre = pre.slice(0, i); }
    // DATALOG/SETTINGS/ERRORLOG gehören zur Karte selbst
    while (pre.length && /^(DATALOG|SETTINGS|ERRORLOG)$/i.test(pre[pre.length - 1])) pre = pre.slice(0, -1);
    return pre.length ? `${pre.join('/')}/` : '';
  }
  function logicalPath(path, prefix) {
    const p = path.replace(/\\/g, '/');
    const rel = prefix && p.startsWith(prefix) ? p.slice(prefix.length) : p;
    const base = rel.split('/').pop();
    const sm = /^(\d{8})_(\d{6})_([A-Z]{3})\.(edf|crc)$/i.exec(base);
    if (sm) return `DATALOG/${sm[1]}/${base}`;
    return rel;
  }

  /**
   * entries: [{ path, file, sha }] (sha bereits berechnet), M: geparstes Modell genau dieses Exports
   */
  function fingerprint(M, entries) {
    const prefix = commonDir(entries.map(e => e.path));
    const broken = new Set(M.integrity.filter(i => i.structure !== 'ok' || i.crc === 'abweichend').map(i => i.file));
    const files = [];
    for (const e of entries) {
      const cls = RM.parser.resmed.classify(e.path);
      if (cls.kind === 'ignore' || cls.kind === 'unknown' || cls.kind === 'unsupported') continue;
      files.push({ path: logicalPath(e.path, prefix), sha: e.sha, size: e.file.size, kind: cls.kind, broken: broken.has(e.path) });
    }
    const days = {};
    let strStart = null;
    for (const r of M.str?.records || []) {
      if (strStart == null) strStart = r.windowStart;
      days[r.day] = {
        h: r.sig, mask: r.metrics.maskDuration ?? 0, ahi: r.metrics.ahi ?? null, ai: r.metrics.ai ?? null,
        iv: r.intervals.map(iv => [Math.round((iv.start - r.windowStart) / 60000), Math.round((iv.end - r.windowStart) / 60000)]),
      };
    }
    const keys = Object.keys(days).sort();
    const sessions = {};
    const shaByPath = new Map(files.map(f => [f.path, f.sha]));
    let exportEnd = keys.length ? M.str.records[M.str.records.length - 1].windowStart : 0;
    for (const s of M.sessions) {
      const types = {};
      for (const t of SESSION_TYPES) {
        const e = s.files[t];
        if (e) types[t] = shaByPath.get(logicalPath(e.path, prefix));
      }
      sessions[s.id] = { start: s.start, dur: s.durationS, ended: s.endSource === 'EVE' || s.endSource === 'BBB', day: s.utilDay, types };
      exportEnd = Math.max(exportEnd, s.end);
    }
    for (const r of M.str?.records || []) for (const iv of r.intervals) exportEnd = Math.max(exportEnd, iv.end);
    const sch = [...M.settings.history.map(h => `${h.t}|${h.raw}`), ...M.settings.clockChanges.map(c => `${c.t}|Time:${c.oldEpoch}:${c.newEpoch}`)];
    return {
      v: 1, identity: identityOf(M), prefix, files, days, sessions, sch, strStart,
      schStart: M.logStarts?.SCH ?? null, firstDay: keys[0] || null, lastDay: keys[keys.length - 1] || null, exportEnd,
    };
  }

  // ------------------------------------------------------------------ Zustand eines Archivs (Faltung der Importe)
  const TAKES = new Set(['added', 'extended', 'new']);
  function fold(imports) {
    const st = { days: new Map(), sessions: new Map(), sch: new Set(), schMin: Infinity, schMax: -Infinity, strStarts: new Set(), fileShas: new Set(), firstDay: null, lastDay: null, imports: [] };
    for (const imp of [...imports].sort((a, b) => a.seq - b.seq)) {
      const fp = imp.fp, res = imp.resolution || { days: {}, sessions: {} };
      st.imports.push(imp);
      for (const f of imp.files) st.fileShas.add(f.sha);
      if (fp.strStart != null) st.strStarts.add(fp.strStart);
      for (const k of fp.sch) { st.sch.add(k); const t = +k.split('|')[0]; st.schMin = Math.min(st.schMin, t); st.schMax = Math.max(st.schMax, t); }
      for (const [key, d] of Object.entries(fp.days)) {
        const r = res.days[key] ?? (st.days.has(key) ? 'same' : 'added');
        if (TAKES.has(r) || !st.days.has(key)) st.days.set(key, { ...d, importId: imp.id, isLast: key === fp.lastDay });
      }
      for (const [id, s] of Object.entries(fp.sessions)) {
        const r = res.sessions[id] ?? (st.sessions.has(id) ? 'same' : 'added');
        if (TAKES.has(r) || !st.sessions.has(id)) st.sessions.set(id, { ...s, importId: imp.id });
      }
    }
    const keys = [...st.days.keys()].sort();
    st.firstDay = keys[0] || null; st.lastDay = keys[keys.length - 1] || null;
    return st;
  }

  // ------------------------------------------------------------------ Vergleich einzelner Tage / Sessions
  /** a ist ein (zeitlicher) Anfang von b: gleiche Intervalle, nur das letzte von a darf früher enden */
  function ivPrefix(a, b) {
    if (a.length > b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i][0] !== b[i][0]) return false;
      if (i < a.length - 1 ? a[i][1] !== b[i][1] : a[i][1] > b[i][1]) return false;
    }
    return true;
  }
  function dayRelation(old, nu, nuIsLast) {
    if (old.h === nu.h) return { rel: 'same' };
    if (old.isLast && ivPrefix(old.iv, nu.iv) && nu.mask >= old.mask) return { rel: 'extended' };
    if (nuIsLast && ivPrefix(nu.iv, old.iv) && old.mask >= nu.mask) return { rel: 'older' };
    const fields = [];
    if (old.mask !== nu.mask) fields.push('mask');
    if (old.ahi !== nu.ahi) fields.push('ahi');
    if (old.ai !== nu.ai) fields.push('ai');
    if (JSON.stringify(old.iv) !== JSON.stringify(nu.iv)) fields.push('iv');
    return { rel: 'conflict', fields: fields.length ? fields : ['raw'], old: { mask: old.mask, ahi: old.ahi }, nu: { mask: nu.mask, ahi: nu.ahi } };
  }
  /** a ist vollständig in b enthalten oder eine unvollständige Vorstufe von b */
  function sessionCovered(a, b) {
    const ta = Object.keys(a.types), tb = Object.keys(b.types);
    if (!ta.every(t => tb.includes(t))) return false;
    const growing = !a.ended && b.ended && (a.dur ?? 0) <= (b.dur ?? 0);
    return ta.every(t => a.types[t] === b.types[t] || growing) && (tb.length > ta.length || growing);
  }
  function sessionRelation(old, nu) {
    const same = SESSION_TYPES.every(t => old.types[t] === nu.types[t]);
    if (same) return { rel: 'same' };
    if (Math.abs(old.start - nu.start) > 2000) return { rel: 'conflict', fields: ['start'] };
    if (sessionCovered(old, nu)) return { rel: 'extended' };
    if (sessionCovered(nu, old)) return { rel: 'older' };
    return { rel: 'conflict', fields: SESSION_TYPES.filter(t => old.types[t] !== nu.types[t]) };
  }
  const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY_MS);

  // ------------------------------------------------------------------ Vergleich Export ↔ Archiv
  /**
   * st: fold(...) des Ziel-Archivs oder null (neues Gerät); fp: fingerprint(...) des Exports
   * Ergebnis: Bericht mit verdict ∈ blocked | duplicate | new-machine | conflicts | no-overlap | extends
   * Meldungen sind i18n-Schlüssel (deutscher Text) mit Parametern.
   */
  function compare(st, fp, { machineConflict = null } = {}) {
    const R = {
      verdict: null, blocking: [], notes: [], confirm: [],
      days: { added: [], same: [], extended: [], older: [], conflict: [] },
      sessions: { added: [], same: [], extended: [], older: [], conflict: [] },
      period: { from: fp.firstDay, to: fp.lastDay }, gapDays: null, overlap: false,
      newFiles: 0, newBytes: 0, brokenFiles: fp.files.filter(f => f.broken).map(f => f.path),
    };
    const block = (msg, params) => R.blocking.push({ msg, params });
    const note = (msg, params) => R.notes.push({ msg, params });
    const confirm = (id, msg, params) => R.confirm.push({ id, msg, params });

    // 1 + 2: Integrität und Identität
    const id = fp.identity;
    if (id.issues.includes('mixed-serials') || id.issues.includes('edf-serial') || id.issues.includes('target-serial')) block('Die Seriennummern im Export widersprechen sich (Mischexport oder veränderte Dateien).');
    if (id.issues.includes('no-serial') || id.issues.includes('no-product')) block('Das Gerät lässt sich nicht eindeutig bestimmen (Identification.tgt fehlt oder ist unvollständig).');
    if (fp.files.some(f => f.broken && (f.kind === 'ident' || /(^|\/)STR\.edf$/i.test(f.path)))) block('Kerndateien (STR.edf oder Identification.tgt) sind beschädigt.');
    if (!fp.firstDay && !Object.keys(fp.sessions).length) block('Der Export enthält keine auswertbaren Daten.');
    if (machineConflict) block('Gleiche Seriennummer wie das archivierte Gerät „{label}“, aber anderes Modell ({a} ↔ {b}).', machineConflict);
    if (R.brokenFiles.length) note('{n} beschädigte Datei(en) werden nicht archiviert.', { n: R.brokenFiles.length });

    if (!st) {
      R.days.added = Object.keys(fp.days).sort();
      R.sessions.added = Object.keys(fp.sessions).sort();
      for (const f of fp.files) if (!f.broken) { R.newFiles++; R.newBytes += f.size; }
      R.verdict = R.blocking.length ? 'blocked' : 'new-machine';
      if (!R.blocking.length) confirm('new-machine', 'Neues Gerät: Für dieses Gerät wird ein eigenes Archiv angelegt.');
      return R;
    }

    // 4: Duplikat
    for (const f of fp.files) if (!f.broken && !st.fileShas.has(f.sha)) { R.newFiles++; R.newBytes += f.size; }

    // 5: Tage
    for (const [key, d] of Object.entries(fp.days).sort()) {
      const old = st.days.get(key);
      if (!old) { R.days.added.push(key); continue; }
      const r = dayRelation(old, d, key === fp.lastDay);
      if (r.rel === 'conflict') R.days.conflict.push({ key, fields: r.fields, old: r.old, nu: r.nu });
      else R.days[r.rel].push(key);
    }
    // 6: Sessions
    for (const [sid, s] of Object.entries(fp.sessions).sort()) {
      const old = st.sessions.get(sid);
      if (!old) { R.sessions.added.push(sid); continue; }
      const r = sessionRelation(old, s);
      if (r.rel === 'conflict') R.sessions.conflict.push({ key: sid, fields: r.fields });
      else R.sessions[r.rel].push(sid);
    }

    // 7: Kontinuität
    R.overlap = R.days.same.length + R.days.extended.length + R.days.older.length + R.sessions.same.length + R.sessions.extended.length + R.sessions.older.length > 0;
    if (!R.overlap && fp.firstDay && st.lastDay) {
      if (fp.firstDay > st.lastDay) R.gapDays = daysBetween(st.lastDay, fp.firstDay) - 1;
      else if (fp.lastDay < st.firstDay) R.gapDays = daysBetween(fp.lastDay, st.firstDay) - 1;
      else R.gapDays = 0;
      confirm('no-overlap', 'Der Export überschneidet sich nicht mit dem Archiv (Lücke: {n} Tage). Dass er zum selben Datenbestand gehört, lässt sich nur über die Seriennummer belegen.', { n: Math.max(0, R.gapDays) });
    }
    // 8: Protokoll-Konsistenz (SCH)
    if (fp.schStart != null && isFinite(st.schMin)) {
      const from = Math.max(fp.schStart, st.schMin), to = Math.min(fp.exportEnd, st.schMax);
      const fpSch = new Set(fp.sch);
      const missing = [...st.sch].filter(k => { const t = +k.split('|')[0]; return t >= from && t <= to && !fpSch.has(k); });
      if (missing.length) confirm('sch-missing', '{n} Einstellungsänderung(en) aus dem Archiv fehlen im Einstellungsprotokoll dieses Exports (Gerätedaten zurückgesetzt oder Export eines anderen Geräts?).', { n: missing.length });
    }
    // 9: Uhrumstellungen
    const newClock = fp.sch.filter(k => k.includes('|Time:') && !st.sch.has(k));
    if (newClock.length) note('{n} neue Uhrumstellung(en) im Export.', { n: newClock.length });
    // 10: STR-Anker
    if (fp.strStart != null && st.strStarts.size && !st.strStarts.has(fp.strStart)) note('Die Tagesstatistik dieses Exports beginnt an einem anderen Tag als bisher ({d:date}) – vermutlich wurden die Gerätedaten zurückgesetzt oder der Datenträger gewechselt.', { d: fp.strStart });
    if (R.days.extended.length) note('{n} Tag(e) waren beim früheren Export noch nicht abgeschlossen und werden vervollständigt.', { n: R.days.extended.length });
    if (R.sessions.extended.length) note('{n} Session(s) werden durch vollständigere Daten ersetzt (alte Fassung bleibt erhalten).', { n: R.sessions.extended.length });
    if (R.days.older.length + R.sessions.older.length) note('{n} Einträge sind im Archiv bereits vollständiger vorhanden und bleiben unverändert.', { n: R.days.older.length + R.sessions.older.length });

    const conflicts = R.days.conflict.length + R.sessions.conflict.length;
    const nothingNew = !R.newFiles && !R.days.added.length && !R.sessions.added.length && !R.days.extended.length && !R.sessions.extended.length;
    R.verdict = R.blocking.length ? 'blocked' : nothingNew && !conflicts ? 'duplicate' : conflicts ? 'conflicts' : !R.overlap ? 'no-overlap' : 'extends';
    return R;
  }

  /**
   * Auflösung für die Speicherung: decisions = { 'day:YYYY-MM-DD' | 'session:ID': 'keep' | 'new' }
   * Gibt null zurück, solange ein Widerspruch unentschieden ist.
   */
  function resolve(R, decisions = {}) {
    const res = { days: {}, sessions: {} };
    for (const k of ['added', 'same', 'extended', 'older']) {
      for (const key of R.days[k]) res.days[key] = k;
      for (const key of R.sessions[k]) res.sessions[key] = k;
    }
    for (const c of R.days.conflict) { const d = decisions[`day:${c.key}`]; if (!d) return null; res.days[c.key] = d; }
    for (const c of R.sessions.conflict) { const d = decisions[`session:${c.key}`]; if (!d) return null; res.sessions[c.key] = d; }
    return res;
  }

  Object.assign(A, { identityOf, machineKeyOf, fingerprint, fold, compare, resolve, logicalPath, commonDir, ivPrefix, SESSION_TYPES });
})(typeof globalThis !== 'undefined' ? globalThis : window);
