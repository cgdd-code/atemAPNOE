/* SPDX-License-Identifier: Unlicense
 * EDF/EDF+-Parser (ArrayBuffer/DataView).
 * Der ResMed-Header ist Standard-EDF. Offsets: 184 = Header-Bytes, 192 = reserviert
 * ('EDF'/'EDF+D'), 236 = Zahl der Records, 244 = Recorddauer, 252 = ns.
 * Integrität: filesize == hdrsize + nrec·ΣNR·2. Die EDF-.crc ist nicht nachrechenbar und gilt nur als Hinweis.
 * Sentinels: digitale Werte außerhalb [digMin, digMax] → NaN ("nicht erfasst").
 */
(function (g) {
  'use strict';
  const RM = g.RM;
  const U = RM.util;

  /** Fehler mit übersetzbarer Meldung (key = deutscher Text mit Platzhaltern) */
  const M = (k, p) => RM.i18n.msg(k, p);
  class EdfError extends Error {
    constructor(key, params) { super(RM.i18n ? RM.i18n.format(key, params) : key); this.i18n = key; this.params = params; }
  }

  function ascii(u8, o, n) { return U.latin1(u8, o, n).trim(); }

  /** dd.mm.yy + hh.mm.ss → Wanduhr-ms (EDF: yy 85–99 = 19yy, sonst 20yy) */
  function parseStart(dateStr, timeStr) {
    const d = /^(\d\d)\.(\d\d)\.(\d\d)$/.exec(dateStr);
    const t = /^(\d\d)\.(\d\d)\.(\d\d)$/.exec(timeStr);
    if (!d || !t) return null;
    const yy = +d[3];
    const year = yy >= 85 ? 1900 + yy : 2000 + yy;
    const ms = U.wall(year, +d[2], +d[1], +t[1], +t[2], +t[3]);
    const chk = new Date(ms);
    if (chk.getUTCDate() !== +d[1] || chk.getUTCMonth() + 1 !== +d[2] || +t[1] > 23 || +t[2] > 59 || +t[3] > 59) return null;
    return ms;
  }

  /**
   * Header lesen. `buf` muss mindestens den kompletten Header enthalten; `fileSize` ist die echte Dateigröße
   * (bei Lazy-Loading kann buf kürzer als die Datei sein).
   */
  function parseHeader(buf, fileSize = buf.byteLength, name = '') {
    const u8 = new Uint8Array(buf);
    const warnings = [];
    if (u8.length < 256) throw new EdfError('{name}: Datei zu kurz für einen EDF-Header ({n} B)', { name, n: u8.length });
    const version = ascii(u8, 0, 8);
    if (version !== '0') throw new EdfError('{name}: keine EDF-Datei (Versionsfeld "{v}")', { name, v: version });

    const nsig = parseInt(ascii(u8, 252, 4), 10);
    const hdrsize = parseInt(ascii(u8, 184, 8), 10);
    if (!(nsig > 0 && nsig < 1024)) throw new EdfError('{name}: ungültige Signalanzahl "{v}"', { name, v: ascii(u8, 252, 4) });
    if (hdrsize !== 256 + 256 * nsig) throw new EdfError('{name}: Headergröße {a} ≠ 256+256·{n}', { name, a: hdrsize, n: nsig });
    if (u8.length < hdrsize) throw new EdfError('{name}: Header unvollständig ({a} von {b} B gelesen)', { name, a: u8.length, b: hdrsize });

    const n = nsig;
    const TR = 256 + 16 * n, DIM = TR + 80 * n, PMIN = DIM + 8 * n, PMAX = PMIN + 8 * n,
      DMIN = PMAX + 8 * n, DMAX = DMIN + 8 * n, PRE = DMAX + 8 * n, NR = PRE + 80 * n;
    const signals = [];
    let sampleOffset = 0;
    for (let i = 0; i < n; i++) {
      const s = {
        index: i,
        label: ascii(u8, 256 + 16 * i, 16),
        transducer: ascii(u8, TR + 80 * i, 80),
        unit: ascii(u8, DIM + 8 * i, 8),
        physMin: parseFloat(ascii(u8, PMIN + 8 * i, 8)),
        physMax: parseFloat(ascii(u8, PMAX + 8 * i, 8)),
        digMin: parseInt(ascii(u8, DMIN + 8 * i, 8), 10),
        digMax: parseInt(ascii(u8, DMAX + 8 * i, 8), 10),
        prefilter: ascii(u8, PRE + 80 * i, 80),
        nr: parseInt(ascii(u8, NR + 8 * i, 8), 10),
      };
      if (!(s.nr > 0)) throw new EdfError('{name}: Signal "{l}" hat ungültige Samplezahl', { name, l: s.label });
      const span = s.digMax - s.digMin;
      s.gain = span !== 0 && isFinite(span) ? (s.physMax - s.physMin) / span : 1;
      s.offset = isFinite(s.physMin) ? s.physMin - s.digMin * s.gain : 0;
      s.sampleOffset = sampleOffset;     // Position innerhalb eines Records (in Samples)
      sampleOffset += s.nr;
      signals.push(s);
    }
    const samplesPerRecord = sampleOffset;
    const recBytes = samplesPerRecord * 2;
    const nrecHeader = parseInt(ascii(u8, 236, 8), 10);
    const nrecAvailable = Math.floor((fileSize - hdrsize) / recBytes);
    const expectedSize = hdrsize + nrecHeader * recBytes;
    const sizeValid = expectedSize === fileSize;
    let nrec = nrecHeader;
    if (!sizeValid) {
      if (nrecHeader === -1 || nrecAvailable < nrecHeader) {
        warnings.push(M('Datei kürzer als laut Header ({a} statt {b} Records) – nur vollständige Records werden gelesen', { a: nrecAvailable, b: nrecHeader }));
        nrec = nrecAvailable;
      } else {
        warnings.push(M('Dateigröße {a} B ≠ erwartet {b} B (zusätzliche Bytes werden ignoriert)', { a: fileSize, b: expectedSize }));
      }
    }

    const record = U.latin1(u8, 88, 80);
    const patient = ascii(u8, 8, 80);
    const srnIdx = record.indexOf('SRN=');
    const srn = /SRN=(\S+)/.exec(record);
    const start = parseStart(ascii(u8, 168, 8), ascii(u8, 176, 8));
    if (start == null) warnings.push(M('Ungültiges Startdatum/-zeit im Header ("{v}")', { v: `${ascii(u8, 168, 8)} ${ascii(u8, 176, 8)}` }));

    return {
      name, version, patient, record: record.trim(),
      patientIsPlaceholder: /^X( X){3}$/.test(patient) || patient === '',
      serial: srn ? srn[1] : null,
      serialOffset: srnIdx >= 0 ? 88 + srnIdx + 4 : null,
      start, hdrsize,
      reserved: ascii(u8, 192, 44),
      isEdfPlus: /^EDF\+/.test(ascii(u8, 192, 44)),
      nrec, nrecHeader,
      recordDuration: parseFloat(ascii(u8, 244, 8)),
      nsig, signals, samplesPerRecord, recBytes,
      fileSize, expectedSize, sizeValid, warnings,
    };
  }

  /**
   * Ein Signal vollständig dekodieren → Float32Array (physikalisch), Sentinel → NaN.
   * Optional maxSamples: z. B. auf das echte Sessionende kürzen.
   */
  function decodeSignal(buf, hdr, sigIndex, { maxSamples = Infinity, sentinel = true } = {}) {
    const s = hdr.signals[sigIndex];
    const dv = new DataView(buf);
    const total = Math.min(hdr.nrec * s.nr, maxSamples);
    const out = new Float32Array(Math.max(0, total));
    let k = 0;
    for (let r = 0; r < hdr.nrec && k < total; r++) {
      let off = hdr.hdrsize + r * hdr.recBytes + s.sampleOffset * 2;
      for (let j = 0; j < s.nr && k < total; j++, off += 2) {
        const v = dv.getInt16(off, true);
        out[k++] = sentinel && (v < s.digMin || v > s.digMax) ? NaN : v * s.gain + s.offset;
      }
    }
    return out;
  }

  /** Rohwerte (int16) eines Records für alle Signale – für STR (Tagesrecords). */
  function readRecordRaw(buf, hdr, r) {
    const dv = new DataView(buf);
    const base = hdr.hdrsize + r * hdr.recBytes;
    const out = new Int16Array(hdr.samplesPerRecord);
    for (let i = 0; i < out.length; i++) out[i] = dv.getInt16(base + i * 2, true);
    return out;
  }

  function physOrNull(sig, raw) {
    if (raw < sig.digMin || raw > sig.digMax) return null;
    return Math.round((raw * sig.gain + sig.offset) * 1e6) / 1e6;
  }

  RM.parser.edf = { EdfError, parseHeader, parseStart, decodeSignal, readRecordRaw, physOrNull };
})(typeof globalThis !== 'undefined' ? globalThis : window);
