/* SPDX-License-Identifier: Unlicense
 * ResMed-Exportstruktur: Routing → Parsen → normalisiertes Datenmodell.
 * Eingabe: [{ path, file }], wobei file ein File/Blob ist (size, slice(), arrayBuffer()).
 * Formatregeln (siehe docs/FORMAT.md):
 *  - Sessionende = Start + "Recording ends" (EVE/BBB), nicht BRF-Records×60
 *  - Ereignisdauer immer auswerten; SAD −1 → nicht erfasst
 *  - Gerätezeit ohne Zeitzone; SCH "Time:alt:neu" = Uhrumstellung
 *  - STR-Labels sind auf 16 Zeichen gekürzt; Rohwerte außerhalb des Digitalbereichs → null
 */
(function (g) {
  'use strict';
  const RM = g.RM;
  const U = RM.util;
  const EDF = RM.parser.edf;
  const EP = RM.parser.edfplus;
  const TGT = RM.parser.tgt;
  const msg = (k, p) => RM.i18n.msg(k, p);

  const SESSION_RE = /^(\d{8})_(\d{6})_([A-Z]{3})\.edf$/i;
  const KNOWN_SESSION_TYPES = { BRF: 'Atemfluss', BRP: 'Maskendruck', SAD: 'Puls/SpO₂', EVE: 'Ereignisse', BBB: 'Atemzüge', PLD: 'Detaildaten', CSL: 'Cheyne-Stokes' };

  /** Ereignistypen → Codes im OSCAR-Stil. "Apnea" ohne Typ = nicht klassifiziert (A). */
  const EVENT_TYPES = {
    'Apnea': { code: 'A', label: 'Apnoe (nicht klassifiziert)' },
    'Obstructive Apnea': { code: 'OA', label: 'Obstruktive Apnoe' },
    'Central Apnea': { code: 'CA', label: 'Zentrale Apnoe' },
    'Hypopnea': { code: 'H', label: 'Hypopnoe' },
    'Arousal': { code: 'RE', label: 'RERA / Arousal' },
    'RERA': { code: 'RE', label: 'RERA / Arousal' },
    'Flow Limitation': { code: 'FL', label: 'Flusslimitierung' },
    'Periodic Breathing': { code: 'PB', label: 'Periodische Atmung' },
    'Cheyne Stokes Respiration': { code: 'PB', label: 'Periodische Atmung' },
  };

  /** volle Kanalnamen für die auf 16 Zeichen gekürzten STR-Labels */
  const STR_ALIASES = { numberOfMaskEven: 'numberOfMaskEvent', triggerRatioSpon: 'triggerRatioSpont' };

  function classify(path) {
    const norm = path.replace(/\\/g, '/');
    const parts = norm.split('/').filter(Boolean);
    const base = parts[parts.length - 1] || '';
    const parent = (parts[parts.length - 2] || '').toUpperCase();
    const lower = base.toLowerCase();
    if (base === '.DS_Store' || base.startsWith('._') || lower === 'thumbs.db' || lower === 'desktop.ini' || /^readme\b.*\.(txt|md)$/.test(lower)) return { kind: 'ignore', base };
    if (lower.endsWith('.crc')) return { kind: 'crc', base, key: norm.slice(0, -4).toLowerCase() };
    const sm = SESSION_RE.exec(base);
    if (sm) return { kind: 'session', base, id: `${sm[1]}_${sm[2]}`, type: sm[3].toUpperCase() };
    const up = base.toUpperCase();
    if (['STR.EDF', 'SCH.EDF', 'SEV.EDF', 'AEV.EDF', 'EVE.EDF'].includes(up)) return { kind: 'root-edf', base, type: up.slice(0, 3) };
    if (lower === 'identification.tgt') return { kind: 'ident', base };
    if (lower === 'identification.json') return { kind: 'unsupported', base, why: 'AirSense-11-Format (Identification.json) wird noch nicht unterstützt' };
    if (lower.endsWith('.tgt') && (parent === 'SETTINGS' || lower.startsWith('settings'))) return { kind: 'settings', base };
    if (lower === 'errorlog.txt') return { kind: 'errorlog', base };
    if (lower === 'errorlogoneshot.txt') return { kind: 'errorlog-oneshot', base };
    if (lower === 'fsversion.txt') return { kind: 'fsversion', base };
    return { kind: 'unknown', base };
  }

  async function readAll(entry) { return entry.file.arrayBuffer(); }
  async function readText(entry) { return U.latin1(new Uint8Array(await readAll(entry))); }

  /** Nur den Header lesen (für große Wellenformdateien, die erst bei Bedarf geladen werden) */
  async function readHeaderOnly(entry) {
    const first = await entry.file.slice(0, 256).arrayBuffer();
    const u8 = new Uint8Array(first);
    const hs = parseInt(U.latin1(u8, 184, 8).trim(), 10);
    const len = Number.isFinite(hs) && hs > 256 && hs < 1 << 20 ? hs : 256;
    return entry.file.slice(0, Math.min(len, entry.file.size)).arrayBuffer();
  }

  function newModel() {
    return {
      createdAt: new Date().toISOString(),
      device: { product: null, model: null, serial: null, machineId: null, versionId: null, formatGeneration: null, fsVersion: null, serialsInEdf: [], identityIssues: [] },
      settings: { common: null, programs: [], history: [], clockChanges: [] },
      sessions: [],
      days: new Map(),
      str: null,
      deviceEvents: [],
      errorLog: null,
      warnings: [],
      integrity: [],
      pii: [],
      files: { total: 0, byKind: {} },
    };
  }

  /**
   * Hauptfunktion. options.onProgress(done, total, label)
   */
  /** Rang einer Quelle (Archiv: Zeitpunkt des Exports); einzelner Import = 0 */
  const rankOf = e => e?.src?.rank ?? 0;
  const newer = (a, b) => !a || rankOf(b) >= rankOf(a);

  /**
   * options.strChoice: { 'YYYY-MM-DD': importId } – welcher STR-Stand je Tag gilt (Archiv, sonst der neueste)
   */
  async function load(entries, { onProgress = () => {}, strChoice = null } = {}) {
    const M = newModel();
    // msg: deutscher Text = i18n-Schlüssel (oder RM.i18n.msg-Objekt); Übersetzung erst bei der Anzeige
    const warn = (file, text, level = 'warn', params) => M.warnings.push({ level, file, msg: text, params });
    const crcs = new Map();
    const groups = { session: new Map(), root: [], ident: null, settings: new Map(), errorlog: [], oneshot: null, fsversion: null };

    for (const e of entries) {
      const c = classify(e.path);
      e.cls = c;
      M.files.total++;
      M.files.byKind[c.kind] = (M.files.byKind[c.kind] || 0) + 1;
      switch (c.kind) {
        case 'crc': crcs.set(c.key, e); break;
        case 'session': {
          if (!groups.session.has(c.id)) groups.session.set(c.id, {});
          const grp = groups.session.get(c.id);
          if (!KNOWN_SESSION_TYPES[c.type]) warn(e.path, 'Unbekannter Session-Dateityp "{type}" – übersprungen', 'info', { type: c.type });
          else grp[c.type] = e;
          break;
        }
        case 'root-edf': groups.root.push(e); break;
        case 'ident': if (newer(groups.ident, e)) groups.ident = e; break;
        case 'settings': { const k = c.base.toLowerCase(); if (newer(groups.settings.get(k), e)) groups.settings.set(k, e); break; }
        case 'errorlog': groups.errorlog.push(e); break;
        case 'errorlog-oneshot': if (newer(groups.oneshot, e)) groups.oneshot = e; break;
        case 'fsversion': if (newer(groups.fsversion, e)) groups.fsversion = e; break;
        case 'ignore': break;
        case 'unsupported': warn(e.path, c.why, 'warn'); break;
        default: warn(e.path, 'Unbekannte Datei – wird ignoriert', 'info');
      }
    }
    const crcFor = e => crcs.get(e.path.replace(/\\/g, '/').replace(/\.[^.\/]+$/, '').toLowerCase());

    const steps = 4 + groups.root.length + groups.session.size;
    let done = 0;
    const tick = async label => { onProgress(++done, steps, label); await U.nextTick(); };

    // ---------------------------------------------------------------- Identifikation & Einstellungen
    if (groups.ident) {
      const buf = await readAll(groups.ident);
      const { map } = TGT.parse(U.latin1(new Uint8Array(buf)));
      Object.assign(M.device, {
        product: map.PNA ?? null, model: map.SID ?? null, serial: map.SRN ?? null,
        machineId: map.MID != null ? parseInt(map.MID, 16) : null,
        versionId: map.VID != null ? parseInt(map.VID, 10) : null,
        formatGeneration: map.FGT ?? null,
      });
      await checkTgt(groups.ident, buf, map);
    } else warn(null, 'Identification.tgt fehlt – Geräteangaben unvollständig');

    const programs = [];
    for (const e of [...groups.settings.values()].sort((a, b) => a.cls.base.localeCompare(b.cls.base))) {
      const buf = await readAll(e);
      const { map } = TGT.parse(U.latin1(new Uint8Array(buf)));
      await checkTgt(e, buf, map);
      const b = e.cls.base;
      if (/^SettingsCommonInfo/i.test(b)) M.settings.common = { file: e.path, raw: map, items: TGT.interpret(map) };
      else if (/^SettingsInfo(\d*)\.tgt$/i.test(b)) {
        const num = parseInt(/^SettingsInfo(\d*)/i.exec(b)[1] || '1', 10);
        programs.push({ file: e.path, number: num, raw: map, items: TGT.interpret(map) });
      } else if (/^SettingsTargetInfo/i.test(b)) {
        if (map.SRN && M.device.serial && map.SRN !== M.device.serial) { warn(e.path, 'Seriennummer in SettingsTargetInfo weicht von Identification.tgt ab'); M.device.identityIssues.push('target-serial'); }
        if (!M.device.serial && map.SRN) M.device.serial = map.SRN;
      }
    }
    const names = M.settings.common?.raw || {};
    for (const p of programs) {
      p.name = names[`WP${p.number}`] || `Programm ${p.number}`;
      p.mode = TGT.MAPPING.MOP.decode(p.raw.MOP ?? '0');
    }
    M.settings.programs = programs;
    await tick(msg('Einstellungen'));

    async function checkTgt(e, buf, map) {
      const ce = crcFor(e);
      let crc = 'fehlt';
      if (ce) {
        const cb = new DataView(await readAll(ce));
        crc = cb.byteLength >= 4 && cb.getUint32(0, true) === TGT.crc32(new Uint8Array(buf)) ? 'ok' : 'abweichend';
        if (crc === 'abweichend') warn(e.path, 'CRC32 stimmt nicht – Datei möglicherweise beschädigt oder verändert');
      }
      M.integrity.push({ file: e.path, kind: 'tgt', size: buf.byteLength, structure: 'ok', crc });
      if (map.SRN) {
        const u8 = new Uint8Array(buf);
        const off = U.latin1(u8).indexOf(map.SRN);
        M.pii.push({ file: e.path, offset: off, length: map.SRN.length, type: 'serial', note: msg('#SRN – Seriennummer') });
      }
      if (map.PAT != null) {
        const off = U.latin1(new Uint8Array(buf)).indexOf('#PAT');
        M.pii.push({ file: e.path, offset: off, length: 4 + 1 + map.PAT.length, type: 'health', note: msg('#PAT – Diagnosecode ({v})', { v: TGT.MAPPING.PAT.decode(map.PAT) }) });
      }
      if (map.PHT != null) {
        const off = U.latin1(new Uint8Array(buf)).indexOf('#PHT');
        M.pii.push({ file: e.path, offset: off, length: 4 + 1 + map.PHT.length, type: 'health', note: msg('#PHT – Körpergröße') });
      }
      for (const k of ['RTX', 'WP1', 'WP2']) {
        if (map[k] != null) M.pii.push({ file: e.path, offset: U.latin1(new Uint8Array(buf)).indexOf(`#${k}`), length: map[k].length + 5, type: 'user-text', note: msg('#{k} – frei beschriftbar ({v})', { k, v: `"${map[k]}"` }) });
      }
    }

    // ---------------------------------------------------------------- Fehlerprotokoll / Version
    if (groups.fsversion) M.device.fsVersion = (await readText(groups.fsversion)).trim();
    // Fehlerprotokoll: Ringpuffer; aus mehreren Ständen (Archiv) werden die Einträge vereinigt
    const logs = groups.errorlog.sort((a, b) => rankOf(a) - rankOf(b));
    for (const e of logs) {
      const log = RM.parser.errorlog.parse(await readText(e));
      if (!M.errorLog) { M.errorLog = log; M.errorLog.file = e.path; continue; }
      const seen = new Set(M.errorLog.entries.map(x => `${x.t}|${x.message}`));
      for (const x of log.entries) if (!seen.has(`${x.t}|${x.message}`)) M.errorLog.entries.push({ ...x, position: M.errorLog.entries.length });
      M.errorLog.header = log.header; M.errorLog.file = e.path;
    }
    if (groups.oneshot) {
      const t = await readText(groups.oneshot);
      M.errorLogOneShotEmpty = !t.trim();
    }
    await tick(msg('Fehlerprotokoll'));

    // ---------------------------------------------------------------- EDF-Hilfen
    const edfIntegrity = (e, hdr, error) => {
      M.integrity.push({
        file: e.path, kind: 'edf', size: e.file.size,
        structure: error ? 'Fehler' : hdr.sizeValid ? 'ok' : 'abweichend',
        crc: crcFor(e) ? 'nicht prüfbar (EDF)' : 'fehlt',
        note: error ? (error.i18n ? msg(error.i18n, error.params) : String(error.message || error)) : hdr.warnings,
      });
      if (hdr) {
        for (const w of hdr.warnings) warn(e.path, w);
        if (hdr.serial) {
          M.device.serialsInEdf.push(hdr.serial);
          M.pii.push({ file: e.path, offset: hdr.serialOffset, length: hdr.serial.length, type: 'serial', note: msg('SRN= im EDF-Recordfeld') });
        }
        if (!hdr.patientIsPlaceholder) {
          warn(e.path, 'EDF-Patientenfeld enthält Daten (kein ResMed-Platzhalter) – mögliche personenbezogene Daten', 'warn');
          M.pii.push({ file: e.path, offset: 8, length: 80, type: 'patient', note: msg('EDF-Patientenfeld') });
        }
      }
    };
    async function parseEdfFull(e) {
      const buf = await readAll(e);
      try {
        const hdr = EDF.parseHeader(buf, e.file.size, e.path);
        edfIntegrity(e, hdr);
        return { buf, hdr };
      } catch (err) {
        edfIntegrity(e, null, err);
        warn(e.path, err.i18n || err.message, 'error', err.params);
        return null;
      }
    }

    // ---------------------------------------------------------------- Root-EDF (STR/SCH/SEV/AEV)
    // Mehrere Stände (Archiv): STR je Tag auswählen, Protokolle vereinigen (Duplikate entfernen)
    const strList = [];
    const seenAnn = new Set();
    for (const e of groups.root.sort((a, b) => rankOf(a) - rankOf(b))) {
      const r = await parseEdfFull(e);
      await tick(e.cls.base);
      if (!r) continue;
      const type = e.cls.type;
      if (r.hdr.start != null) { M.logStarts = M.logStarts || {}; M.logStarts[type] = Math.min(M.logStarts[type] ?? Infinity, r.hdr.start); }
      if (type === 'STR') strList.push({ str: parseStr(r.buf, r.hdr, e.path), src: e.src || null, rank: rankOf(e) });
      else {
        const { events } = EP.parseAnnotations(r.buf, r.hdr);
        for (const ev of events) {
          if (ev.text === 'Recording starts' || ev.text === 'Recording ends') continue;
          const t = r.hdr.start + ev.onset * 1000;
          const annKey = `${type}|${t}|${ev.text}`;
          if (seenAnn.has(annKey)) continue;
          seenAnn.add(annKey);
          const kv = EP.splitKeyValues(ev.text);
          if (type === 'SCH') {
            if (kv.key === 'Time' && kv.values.length === 2) {
              const oldE = +kv.values[0], newE = +kv.values[1];
              M.settings.clockChanges.push({ t, oldEpoch: oldE, newEpoch: newE, oldWall: oldE * 1000, newWall: newE * 1000, deltaS: newE - oldE });
            } else {
              M.settings.history.push({
                t, key: kv.key, oldValue: kv.values.length >= 2 ? kv.values[0] : null,
                newValue: kv.values.length >= 2 ? kv.values.slice(1).join(':') : kv.values.join(':'),
                raw: ev.text, health: ['Pathology', 'Height'].includes(kv.key),
              });
              if (kv.key === 'Pathology' || kv.key === 'Height') {
                M.pii.push({ file: e.path, offset: null, length: ev.text.length, type: 'health', note: msg('SCH: {k} (Record {r})', { k: kv.key, r: ev.record }) });
              }
            }
          } else {
            M.deviceEvents.push({ source: type, t, type: kv.key, value: kv.values.join(':') || null, durationS: ev.duration, raw: ev.text });
          }
        }
      }
    }
    M.deviceEvents.sort((a, b) => a.t - b.t);
    M.settings.history.sort((a, b) => a.t - b.t);
    M.str = mergeStr(strList, strChoice);

    // ---------------------------------------------------------------- Sessions
    const ids = [...groups.session.keys()].sort();
    for (const id of ids) {
      const grp = groups.session.get(id);
      const s = await buildSession(id, grp);
      if (s) M.sessions.push(s);
      await tick(msg('Session {id}', { id }));
    }
    // Pfad-Ordner vs. Dateiname wird bewusst nicht erzwungen; Sessions werden nach Start sortiert.
    M.sessions.sort((a, b) => a.start - b.start);
    for (let i = 1; i < M.sessions.length; i++) {
      const p = M.sessions[i - 1], c = M.sessions[i];
      if (p.end > c.start) warn(p.id, 'Session überlappt die nächste Session {id} um {s} s', 'warn', { id: c.id, s: Math.round((p.end - c.start) / 1000) });
    }

    async function buildSession(id, grp) {
      const startFromName = U.wall(+id.slice(0, 4), +id.slice(4, 6), +id.slice(6, 8), +id.slice(9, 11), +id.slice(11, 13), +id.slice(13, 15));
      const s = {
        id, start: startFromName, end: null, durationS: null, nominalS: null, endSource: null,
        utilDay: null, files: {}, headers: {}, events: [], breaths: null,
        oximetry: { available: false, pulse: null, spo2: null, rate: 1 },
        waveformInfo: {}, missing: [],
      };
      for (const t of ['BRF', 'BRP', 'EVE', 'BBB', 'SAD']) if (!grp[t]) s.missing.push(t);
      if (s.missing.length) warn(id, 'Session unvollständig – fehlend: {f}', 'warn', { f: s.missing.join(', ') });

      // Wellenformen: nur Header jetzt, Daten später (lazy)
      for (const t of ['BRF', 'BRP']) {
        const e = grp[t];
        if (!e) continue;
        try {
          const hdr = EDF.parseHeader(await readHeaderOnly(e), e.file.size, e.path);
          edfIntegrity(e, hdr);
          s.files[t] = e; s.headers[t] = hdr;
          s.waveformInfo[t] = hdr.signals.map(sig => ({ label: sig.label, unit: sig.unit, rate: sig.nr / hdr.recordDuration }));
          s.nominalS = Math.max(s.nominalS || 0, hdr.nrec * hdr.recordDuration);
        } catch (err) { edfIntegrity(e, null, err); warn(e.path, err.i18n || err.message, 'error', err.params); }
      }
      // Startzeit: Header bevorzugt, Dateiname als Fallback
      const anyHdr = s.headers.BRF || s.headers.BRP;
      if (anyHdr?.start != null) {
        if (Math.abs(anyHdr.start - startFromName) > 2000) warn(id, 'Header-Startzeit {t:dt} weicht vom Dateinamen ab – Header wird verwendet', 'warn', { t: anyHdr.start });
        s.start = anyHdr.start;
      }

      let endOnset = null;
      if (grp.EVE) {
        const r = await parseEdfFull(grp.EVE);
        if (r) {
          s.files.EVE = grp.EVE; s.headers.EVE = r.hdr;
          const base = r.hdr.start ?? s.start;
          for (const ev of EP.parseAnnotations(r.buf, r.hdr).events) {
            if (ev.text === 'Recording starts') continue;
            if (ev.text === 'Recording ends') { endOnset = ev.onset; continue; }
            const tdef = EVENT_TYPES[ev.text] || { code: `X:${ev.text}`, label: ev.text };
            if (!EVENT_TYPES[ev.text]) warn(grp.EVE.path, 'Unbekannter Ereignistyp "{t}" – roh übernommen', 'info', { t: ev.text });
            s.events.push({ code: tdef.code, type: ev.text, label: tdef.label, t: base + ev.onset * 1000, onsetS: ev.onset, durationS: ev.duration });
          }
          s.events.sort((a, b) => a.t - b.t);
        }
      }
      if (grp.BBB) {
        const r = await parseEdfFull(grp.BBB);
        if (r) {
          s.files.BBB = grp.BBB; s.headers.BBB = r.hdr;
          const { breaths, end } = parseBreaths(r.buf, r.hdr, r.hdr.start ?? s.start);
          s.breaths = breaths;
          if (endOnset == null && end != null) { endOnset = end; s.endSource = 'BBB'; }
        }
      }
      if (grp.SAD) {
        const r = await parseEdfFull(grp.SAD);
        if (r) {
          s.files.SAD = grp.SAD; s.headers.SAD = r.hdr;
          r.hdr.signals.forEach((sig, i) => {
            const data = EDF.decodeSignal(r.buf, r.hdr, i);
            let valid = 0;
            for (let k = 0; k < data.length; k++) if (!Number.isNaN(data[k])) valid++;
            const key = /sao2|spo2/i.test(sig.label) ? 'spo2' : /pulse/i.test(sig.label) ? 'pulse' : null;
            if (key && valid > 0) { s.oximetry[key] = data; s.oximetry.available = true; s.oximetry.rate = sig.nr / r.hdr.recordDuration; }
          });
        }
      }

      if (endOnset != null) { s.durationS = endOnset; s.endSource = s.endSource || 'EVE'; }
      else if (s.nominalS != null) { s.durationS = s.nominalS; s.endSource = 'BRF (nominell)'; warn(id, 'Kein "Recording ends" – Sessionende aus Wellenformlänge (aufgerundet)'); }
      else if (s.breaths?.n) { s.durationS = (s.breaths.t[s.breaths.n - 1] - s.start) / 1000; s.endSource = 'letzter Atemzug'; }
      else { warn(id, 'Session ohne verwertbare Daten – übersprungen', 'error'); return null; }
      s.end = s.start + s.durationS * 1000;
      s.utilDay = U.utilDay(s.start);
      return s;
    }

    // ---------------------------------------------------------------- Tage
    if (M.str) {
      for (const rec of M.str.records) {
        M.days.set(rec.day, { key: rec.day, windowStart: rec.windowStart, str: rec, sessions: [] });
      }
    }
    for (const s of M.sessions) {
      if (!M.days.has(s.utilDay)) M.days.set(s.utilDay, { key: s.utilDay, windowStart: U.dayKeyToMs(s.utilDay) + 12 * U.HOUR_MS, str: null, sessions: [] });
      M.days.get(s.utilDay).sessions.push(s);
    }
    M.days = new Map([...M.days.entries()].sort((a, b) => a[0].localeCompare(b[0])));

    // ---------------------------------------------------------------- Konsistenz
    const serials = new Set(M.device.serialsInEdf);
    if (serials.size > 1) { warn(null, 'Mischexport: {n} verschiedene Seriennummern in den EDF-Dateien', 'warn', { n: serials.size }); M.device.identityIssues.push('mixed-serials'); }
    if (M.device.serial && serials.size && !serials.has(M.device.serial)) { warn(null, 'Seriennummer der EDF-Dateien passt nicht zu Identification.tgt'); M.device.identityIssues.push('edf-serial'); }
    M.device.edfSerials = [...serials];
    if (!M.device.serial && serials.size) M.device.serial = [...serials][0];
    delete M.device.serialsInEdf;
    if (!M.str) warn(null, 'STR.edf fehlt – keine Tageszusammenfassungen (Langzeitstatistik nur aus Sessions)');
    for (const c of M.settings.clockChanges) {
      warn('SCH.edf', 'Geräteuhr umgestellt am {t:dt}: {a:dt} → {b:dt} ({d} s). Zeitstempel davor sind entsprechend verschoben.', 'info', { t: c.t, a: c.oldWall, b: c.newWall, d: `${c.deltaS > 0 ? '+' : ''}${c.deltaS}` });
    }

    onProgress(steps, steps, 'fertig');
    RM.analytics.stats?.annotate(M);
    return M;
  }

  // ===================================================================== STR (Tagesrecords)
  /** STR-Stände zusammenführen: je Nutzungstag genau ein Record (Wahl laut strChoice, sonst der neueste Stand) */
  function mergeStr(list, choice) {
    if (!list.length) return null;
    if (list.length === 1 && !choice) return list[0].str;
    const byDay = new Map();
    for (const { str, src, rank } of list) {
      for (const rec of str.records) {
        const cand = { rec: { ...rec, source: src?.importId ?? null }, rank, importId: src?.importId ?? null };
        const cur = byDay.get(rec.day);
        const wanted = choice?.[rec.day];
        // Vorrang: ausdrücklich gewählter Stand, dann der neueste
        const score = c => [wanted != null && c.importId === wanted ? 1 : 0, c.rank];
        const [ca, ra] = score(cand), [cb, rb] = cur ? score(cur) : [-1, -Infinity];
        if (ca > cb || (ca === cb && ra >= rb)) byDay.set(rec.day, cand);
      }
    }
    const records = [...byDay.values()].map(c => c.rec).sort((a, b) => a.day.localeCompare(b.day));
    records.forEach((r, i) => { r.index = i; });
    const newest = list.reduce((a, b) => (b.rank >= a.rank ? b : a));
    return { file: newest.str.file, records, channels: newest.str.channels, sources: list.map(l => l.str.file) };
  }

  /** schnelle 53-Bit-Signatur (FNV-1a-Variante) über die Rohwerte eines Records – für den Vergleich gleicher Tage */
  function sigOf(raw) {
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    for (let i = 0; i < raw.length; i++) { const v = raw[i] & 0xffff; h1 = Math.imul(h1 ^ v, 16777619); h2 = Math.imul(h2 ^ (v + i), 2246822519); }
    return ((h2 >>> 0) & 0x1fffff).toString(16).padStart(6, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
  }

  function parseStr(buf, hdr, file) {
    const sigs = hdr.signals;
    const idx = Object.fromEntries(sigs.map((s, i) => [STR_ALIASES[s.label] || s.label, i]));
    const records = [];
    if (hdr.start == null) return { records, channels: [] };
    for (let r = 0; r < hdr.nrec; r++) {
      const raw = EDF.readRecordRaw(buf, hdr, r);
      const windowStart = hdr.start + r * hdr.recordDuration * 1000;
      const metrics = {};
      for (const [name, i] of Object.entries(idx)) {
        const sig = sigs[i];
        if (sig.nr !== 1) continue;
        metrics[name] = EDF.physOrNull(sig, raw[sig.sampleOffset]);
      }
      const intervals = [];
      if (idx.onTime != null && idx.offTime != null) {
        const on = sigs[idx.onTime], off = sigs[idx.offTime];
        for (let k = 0; k < Math.min(on.nr, off.nr); k++) {
          const a = raw[on.sampleOffset + k], b = raw[off.sampleOffset + k];
          if (a === 0 && b === 0) continue;
          if (a < 0 || b < 0 || a > 1440 || b > 1440 || b < a) continue;
          intervals.push({ start: windowStart + a * 60000, end: windowStart + b * 60000 });
        }
      }
      const maskMin = metrics.maskDuration || 0;
      records.push({
        index: r, day: U.utilDay(windowStart + 1000), windowStart, intervals, metrics, sig: sigOf(raw),
        used: maskMin > 0 || intervals.length > 0,
        usageS: maskMin * 60,
        modeLabel: metrics.operatingMode != null ? (TGT.MODE[metrics.operatingMode] ?? `Code ${metrics.operatingMode}`) : null,
        maskLabel: metrics.usedMask != null ? (TGT.MASK[metrics.usedMask] ?? `Code ${metrics.usedMask} (unbekannt)`) : null,
      });
    }
    return { file, records, channels: sigs.map(s => ({ label: STR_ALIASES[s.label] || s.label, rawLabel: s.label, unit: s.unit, nr: s.nr })) };
  }

  // ===================================================================== BBB (Atemzüge)
  const BREATH_KEYS = ['Trig', 'Cycle', 'PS', 'Leak', 'TiVol', 'MinVol', 'EPAP', 'RR', 'Ti', 'TE', 'O2', 'IE', 'AMV'];
  function parseBreaths(buf, hdr, start) {
    const { events } = EP.parseAnnotations(buf, hdr);
    let end = null;
    const rows = [];
    // Atemzüge bestehen aus mehreren Texten mit gleichem Record (Trig…AMV)
    let cur = null;
    for (const ev of events) {
      if (ev.text === 'Recording ends') { end = ev.onset; continue; }
      if (ev.text === 'Recording starts') continue;
      const c = ev.text.indexOf(':');
      if (c < 0) continue;
      if (!cur || cur.record !== ev.record) { cur = { record: ev.record, onset: ev.onset, v: {} }; rows.push(cur); }
      cur.v[ev.text.slice(0, c)] = parseFloat(ev.text.slice(c + 1));
    }
    const n = rows.length;
    const keys = new Set(BREATH_KEYS);
    for (const r of rows) for (const k of Object.keys(r.v)) keys.add(k);
    const t = new Float64Array(n);
    const cols = {};
    for (const k of keys) cols[k] = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      t[i] = start + rows[i].onset * 1000;
      for (const k of keys) {
        let v = rows[i].v[k];
        if (v == null || Number.isNaN(v)) v = NaN;
        else if (k === 'O2' && v === 0) v = NaN;          // kein Oximeter
        else if (k === 'RR' && v === 0) v = NaN;          // gleitende Berechnung noch nicht eingeschwungen
        cols[k][i] = v;
      }
    }
    // abgeleitet: IPAP = EPAP + PS
    if (cols.EPAP && cols.PS) {
      cols.IPAP = new Float32Array(n);
      for (let i = 0; i < n; i++) cols.IPAP[i] = cols.EPAP[i] + cols.PS[i];
    }
    return { breaths: { n, t, cols }, end };
  }

  // ===================================================================== Wellenformen (lazy)
  const cache = new Map();   // session.id → Promise
  const CACHE_MAX = 3;
  function loadWaveforms(session) {
    if (cache.has(session.id)) {
      const p = cache.get(session.id); cache.delete(session.id); cache.set(session.id, p); return p;
    }
    const p = (async () => {
      const out = {};
      for (const t of ['BRF', 'BRP']) {
        const e = session.files[t];
        if (!e) continue;
        const buf = await e.file.arrayBuffer();
        const hdr = EDF.parseHeader(buf, e.file.size, e.path);
        hdr.signals.forEach((sig, i) => {
          const rate = sig.nr / hdr.recordDuration;
          const maxSamples = Math.ceil(session.durationS * rate) + 1;   // Null-Padding nach Sessionende abschneiden
          out[sig.label] = { rate, unit: sig.unit, start: hdr.start ?? session.start, data: EDF.decodeSignal(buf, hdr, i, { maxSamples }) };
        });
      }
      return out;
    })();
    cache.set(session.id, p);
    while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
    return p;
  }

  /** FileList / File[] (aus <input>) → Einträge */
  function entriesFromFileList(list) {
    return [...list].map(f => ({ path: f.webkitRelativePath || f.relPath || f.name, file: f }));
  }

  // Bei Änderungen an der Auswertung erhöhen (ungültig machen abgeleiteter Daten im Archiv)
  const PARSER_VERSION = 2;
  RM.parser.resmed = { load, loadWaveforms, classify, entriesFromFileList, EVENT_TYPES, STR_ALIASES, BREATH_KEYS, PARSER_VERSION };
})(typeof globalThis !== 'undefined' ? globalThis : window);
