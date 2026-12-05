#!/usr/bin/env node
/* SPDX-License-Identifier: Unlicense
 *
 * Erzeugt SYNTHETISCHE Demodaten im Format einer ResMed-Stellar-150-SD-Karte (demo-data/).
 * Alle Werte sind erfunden (deterministischer Zufallsgenerator mit festem Seed) – keine echten
 * Patientendaten. Die Seriennummer ist ein offensichtlicher Platzhalter; Diagnose und Körpergröße
 * fehlen bewusst.
 *
 * Aufruf:  node tools/make-demo-data.js [zielordner]     (Standard: ./demo-data)
 * Ergebnis: STR/SCH/SEV/AEV.edf, Identification.tgt, SETTINGS/*.tgt, DATALOG/<datum>/*_{BRF,BRP,EVE,BBB,SAD}.edf,
 *           ERRORLOG/*, zugehörige .crc; Sollwerte für die Tests in tests/demo-expected.json.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const OUT = path.resolve(process.argv[2] || path.join(__dirname, '..', 'demo-data'));
const SERIAL = '000000000000012345';          // Platzhalter, offensichtlich nicht echt
const DAYS = 60;                               // Länge der Tagesstatistik (STR)
const FIRST_DAY = Date.UTC(2025, 4, 2);        // 2025-05-02 (Nutzungstag des ersten STR-Records)
const DETAIL_NIGHTS = 4;                       // die letzten N genutzten Nächte bekommen Detaildaten
const UNUSED = new Set([9, 23, 41]);           // Tage ohne Nutzung (Index)
const SPLIT_NIGHT = 1;                         // diese Detailnacht (0-basiert) hat zwei Sessions

/* ------------------------------------------------------------------ deterministischer Zufall */
let seed = 0x5eed1234;
function rnd() { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
const uni = (a, b) => a + (b - a) * rnd();
function gauss(m = 0, s = 1) { const u = Math.max(1e-9, rnd()), v = rnd(); return m + s * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const round = (v, d = 0) => Math.round(v * 10 ** d) / 10 ** d;

/* ------------------------------------------------------------------ Zeit (Wanduhr als UTC-ms) */
const pad = (n, w = 2) => String(n).padStart(w, '0');
const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const D = ms => new Date(ms);
const ymd = ms => `${D(ms).getUTCFullYear()}${pad(D(ms).getUTCMonth() + 1)}${pad(D(ms).getUTCDate())}`;
const hms = ms => `${pad(D(ms).getUTCHours())}${pad(D(ms).getUTCMinutes())}${pad(D(ms).getUTCSeconds())}`;
const dayKey = ms => `${D(ms).getUTCFullYear()}-${pad(D(ms).getUTCMonth() + 1)}-${pad(D(ms).getUTCDate())}`;

/* ------------------------------------------------------------------ EDF-Writer */
function field(v, n) { const s = String(v); if (s.length > n) throw new Error(`EDF-Feld zu lang: "${s}" > ${n}`); return s.padEnd(n, ' '); }
function num8(v) { let s = String(v); if (s.length > 8) s = String(+Number(v).toPrecision(6)); return field(s, 8); }

/**
 * signals: [{ label, unit, physMin, physMax, digMin, digMax, nr, transducer, prefilter }]
 * records: Array von Int16Array (Länge = Summe nr)
 */
function writeEdf(file, { start, recordDuration, plus = false, signals, records }) {
  const ns = signals.length;
  const hdrBytes = 256 + 256 * ns;
  const d = D(start);
  let h = '';
  h += field('0', 8);
  h += field('X X X X', 80);
  h += field(`Startdate ${pad(d.getUTCDate())}-${MON[d.getUTCMonth()]}-${d.getUTCFullYear()} X X X SRN=${SERIAL}  MID=27  VID=9`, 80);
  h += field(`${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}.${pad(d.getUTCFullYear() % 100)}`, 8);
  h += field(`${pad(d.getUTCHours())}.${pad(d.getUTCMinutes())}.${pad(d.getUTCSeconds())}`, 8);
  h += field(hdrBytes, 8);
  h += field(plus ? 'EDF+D' : 'EDF', 44);
  h += field(records.length, 8);
  h += field(recordDuration, 8);
  h += field(ns, 4);
  const per = (k, n, f = x => x) => signals.map(s => field(f(s[k] ?? ''), n)).join('');
  h += per('label', 16) + per('transducer', 80) + per('unit', 8);
  h += signals.map(s => num8(s.physMin)).join('') + signals.map(s => num8(s.physMax)).join('');
  h += signals.map(s => num8(s.digMin)).join('') + signals.map(s => num8(s.digMax)).join('');
  h += per('prefilter', 80) + per('nr', 8) + per('reserved', 32);
  if (h.length !== hdrBytes) throw new Error(`Headerlänge ${h.length} ≠ ${hdrBytes}`);
  const sumNr = signals.reduce((a, s) => a + s.nr, 0);
  const body = Buffer.alloc(records.length * sumNr * 2);
  records.forEach((rec, r) => { for (let i = 0; i < sumNr; i++) body.writeInt16LE(rec[i] | 0, (r * sumNr + i) * 2); });
  const buf = Buffer.concat([Buffer.from(h, 'latin1'), body]);
  writeFile(file, buf);
  // EDF-.crc: Verfahren unbekannt – 8 Byte Platzhalter
  const crc = Buffer.alloc(8); for (let i = 0; i < 8; i++) crc[i] = Math.floor(rnd() * 256);
  writeFile(file.replace(/\.edf$/i, '.crc'), crc);
}

/** physikalisch → digital */
function dig(sig, v) {
  if (v == null || !isFinite(v)) return sig.digMin - 1;           // außerhalb des Bereichs = „nicht erfasst“
  const x = Math.round((v - sig.physMin) / (sig.physMax - sig.physMin) * (sig.digMax - sig.digMin) + sig.digMin);
  return clamp(x, sig.digMin, sig.digMax);
}

/** EDF+-Annotationsdatei: ein Record je TAL-Gruppe (wie ResMed), Zeitstempel-TAL "+0" je Record */
function writeAnnotations(file, start, groups, nr) {
  const sig = { label: 'EDF Annotations', unit: '', physMin: -1, physMax: 1, digMin: -32768, digMax: 32767, nr, transducer: '', prefilter: '' };
  const records = [['Recording starts', 0], ...groups].map(([texts, onset, dur]) => {
    const list = Array.isArray(texts) ? texts : [texts];
    const tal = `+0\x14\x14\x00${onset === 0 ? '+00000' : `+${round(onset, 2)}`}\x15${dur ?? 0}\x14${list.join('\x14')}\x14\x00`;
    const bytes = Buffer.alloc(nr * 2);
    if (tal.length > bytes.length) throw new Error(`TAL zu lang für ${nr} Samples: ${tal.length}`);
    bytes.write(tal, 'latin1');
    const rec = new Int16Array(nr);
    for (let i = 0; i < nr; i++) rec[i] = bytes.readInt16LE(i * 2);
    return rec;
  });
  writeEdf(file, { start, recordDuration: 1, plus: true, signals: [sig], records });
}

/* ------------------------------------------------------------------ Dateien */
let fileCount = 0;
function writeFile(rel, data) {
  const p = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, data);
  fileCount++;
}
function crc32(buf) { return zlib.crc32 ? zlib.crc32(buf) >>> 0 : crc32js(buf); }
function crc32js(buf) { let c = ~0; for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; }
function writeTgt(rel, pairs) {
  const txt = Buffer.from(pairs.map(([k, v]) => `#${k} ${v}\n`).join(''), 'latin1');
  writeFile(rel, txt);
  const c = Buffer.alloc(4); c.writeUInt32LE(crc32(txt)); writeFile(rel.replace(/\.tgt$/, '.crc'), c);
}

/* ================================================================== Nutzungsplan */
const hex = v => Math.round(v).toString(16).toUpperCase();
const SET = { ipapMax: 20, epapMin: 5, epapMax: 11, psMin: 3, psMax: 10, targetVa: 4.5, backupRate: 14, riseMs: 300, fallMs: 200, tiMin: 0.5, tiMax: 1.6 };

const plan = [];   // je Tag: { key, windowStart, used, intervals: [{start,end}] (ms) }
for (let i = 0; i < DAYS; i++) {
  const windowStart = FIRST_DAY + i * 86400000 + 12 * 3600000;
  const key = dayKey(FIRST_DAY + i * 86400000);
  if (UNUSED.has(i)) { plan.push({ key, windowStart, used: false, intervals: [] }); continue; }
  const bedMin = Math.round(clamp(gauss(22.6 * 60, 35), 21 * 60, 24.5 * 60));          // Minuten ab 0:00 des Tages
  const durMin = Math.round(clamp(gauss(7.4 * 60, 50), 4.2 * 60, 9.5 * 60));
  const s = FIRST_DAY + i * 86400000 + bedMin * 60000;
  const intervals = [];
  if (rnd() < 0.25) {                                                               // nächtliche Pause (Toilette o. Ä.)
    const a = Math.round(durMin * uni(0.3, 0.6)), gap = Math.round(uni(4, 25));
    intervals.push({ start: s, end: s + a * 60000 }, { start: s + (a + gap) * 60000, end: s + (durMin + gap) * 60000 });
  } else intervals.push({ start: s, end: s + durMin * 60000 });
  plan.push({ key, windowStart, used: true, intervals });
}
// Detailnächte: die letzten genutzten Tage; eine davon mit erzwungener Zwei-Session-Nacht
const detailIdx = plan.map((p, i) => (p.used ? i : -1)).filter(i => i >= 0).slice(-DETAIL_NIGHTS);
detailIdx.forEach((i, n) => {
  const p = plan[i];
  const s = p.intervals[0].start, e = Math.min(p.intervals[p.intervals.length - 1].end, s + 375 * 60000);   // max. 6¼ h (Dateigröße im Repo)
  if (n === SPLIT_NIGHT) {
    const a = Math.round((e - s) / 60000 * 0.45), gap = 9;
    p.intervals = [{ start: s, end: s + a * 60000 }, { start: s + (a + gap) * 60000, end: e }];
  } else p.intervals = [{ start: s, end: e }];
  p.detail = true;
});

/* ================================================================== Atemzüge, Ereignisse, Wellenformen */
function simulateSession(start, durS, ahiTarget) {
  const breaths = [];
  const events = [];
  // Ereignisse: Hypopnoen (Dauer 0 wie beim Stellar) und wenige Apnoen (10–18 s)
  const nEv = Math.max(1, Math.round(ahiTarget * durS / 3600));
  const nA = Math.max(0, Math.round(nEv * uni(0.03, 0.12)));
  const taken = [];
  const place = minGap => { for (let k = 0; k < 200; k++) { const t = round(uni(240, durS - 120), 1); if (taken.every(x => Math.abs(x - t) > minGap)) { taken.push(t); return t; } } return null; };
  // Cluster: Ereignisse häufen sich in REM-artigen Phasen
  for (let k = 0; k < nEv - nA; k++) { const t = place(35); if (t != null) events.push({ type: 'Hypopnea', onset: t, dur: 0 }); }
  for (let k = 0; k < nA; k++) { const t = place(60); if (t != null) events.push({ type: 'Apnea', onset: t, dur: Math.round(uni(10, 18)) }); }
  events.sort((a, b) => a.onset - b.onset);
  const apneaAt = t => events.find(e => e.type === 'Apnea' && t >= e.onset && t < e.onset + e.dur);
  const hypoAt = t => events.some(e => e.type === 'Hypopnea' && t >= e.onset - 14 && t < e.onset + 4);

  // langsame Trends über die Nacht
  const epapBase = uni(7, 9.5), psBase = uni(4, 7);
  const leakEpisodes = Array.from({ length: Math.round(uni(0, 3)) }, () => { const a = uni(600, durS - 1800); return [a, a + uni(300, 1500), uni(14, 32)]; });
  let t = uni(2, 4);
  let rrAvg = 0;
  while (t < durS - 3) {
    const ap = apneaAt(t);
    if (ap) { t = ap.onset + ap.dur + uni(0.5, 1.5); continue; }
    const rr = clamp(gauss(15, 1.6), 9, 24);
    const period = 60 / rr;
    const ti = clamp(period * uni(0.32, 0.4), SET.tiMin, SET.tiMax);
    const hypo = hypoAt(t);
    const vt = clamp(gauss(hypo ? 280 : 520, hypo ? 50 : 55), 150, 900);
    const phase = t / durS;
    const epap = clamp(epapBase + 1.2 * Math.sin(phase * Math.PI) + gauss(0, 0.15), SET.epapMin, SET.epapMax);
    const ps = clamp(psBase + (hypo ? 2.5 : 0) + gauss(0, 0.6), SET.psMin, SET.psMax);
    let leak = clamp(gauss(3, 1.2), 0, 120);
    for (const [a, b, lv] of leakEpisodes) if (t >= a && t <= b) leak = clamp(gauss(lv, 3), 0, 120);
    const mv = vt * rr / 1000;
    rrAvg = rrAvg ? rrAvg * 0.9 + rr * 0.1 : rr;
    breaths.push({
      onset: round(t, 2), period, ti, te: period - ti, vt, rr,
      Trig: rnd() < 0.9 ? 1 : 2, Cycle: rnd() < 0.86 ? 1 : (rnd() < 0.5 ? 2 : 3),
      PS: round(ps, 1), Leak: Math.round(leak), TiVol: Math.round(vt), MinVol: round(mv, 1), EPAP: round(epap, 1),
      RR: breaths.length < 4 ? 0 : Math.round(rrAvg), Ti: round(ti, 2), TE: round(period - ti, 2), IE: round(ti / (period - ti), 2),
      AMV: round(mv * 0.68, 1),
    });
    t += period;
  }

  // Wellenformen 25 Hz: Fluss (l/min) und Maskendruck (cmH2O)
  const rate = 25, n = Math.ceil(durS * rate);
  const flow = new Float32Array(n), pres = new Float32Array(n);
  let bi = 0;
  for (let i = 0; i < n; i++) {
    const ts = i / rate;
    while (bi + 1 < breaths.length && breaths[bi + 1].onset <= ts) bi++;
    const b = breaths[bi];
    const dt = ts - b.onset;
    let f = 0, p = b.EPAP;
    if (b && dt >= 0 && dt < b.period + 0.5 && !apneaAt(ts)) {
      const vL = b.vt / 1000;
      if (dt < b.ti) {
        f = vL * 60 * Math.PI / (2 * b.ti) * Math.sin(Math.PI * dt / b.ti);
        p = b.EPAP + b.PS * (1 - Math.exp(-dt / (SET.riseMs / 1000 / 3)));
      } else {
        const te = dt - b.ti, tau = Math.max(0.3, b.te / 4);
        f = -vL * 60 / tau * Math.exp(-te / tau);
        p = b.EPAP + b.PS * Math.exp(-te / (SET.fallMs / 1000 / 3));
      }
    } else if (apneaAt(ts)) p = b ? b.EPAP : 8;
    flow[i] = f + gauss(0, 0.8);
    pres[i] = p + gauss(0, 0.05);
  }
  return { breaths, events, flow, pres, rate };
}

/* ================================================================== Schreiben */
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const expected = { generator: 'tools/make-demo-data.js', serial: SERIAL, days: DAYS, usedDays: 0, sessions: 0, events: { A: 0, H: 0 }, breaths: 0, detailDays: [], ahiByDay: {} };
const sessions = [];

detailIdx.forEach(i => {
  const p = plan[i];
  const ahiTarget = uni(4, 16);
  p.ev = { A: 0, H: 0 }; p.breaths = [];
  for (const iv of p.intervals) {
    const durS = (iv.end - iv.start) / 1000;
    const sim = simulateSession(iv.start, durS, ahiTarget);
    sessions.push({ day: p.key, start: iv.start, durS, ...sim });
    for (const e of sim.events) p.ev[e.type === 'Apnea' ? 'A' : 'H']++;
    p.breaths.push(...sim.breaths);
  }
});

for (const s of sessions) {
  const id = `${ymd(s.start)}_${hms(s.start)}`;
  const dir = `DATALOG/${ymd(s.start)}`;
  const nrec = Math.ceil(s.durS / 60);
  const per = 60 * s.rate;
  // BRF (Fluss) / BRP (Druck): 60-s-Records, nach dem Ende mit Nullen aufgefüllt (wie das Gerät)
  const wave = (data, sig) => Array.from({ length: nrec }, (_, r) => { const rec = new Int16Array(per); for (let k = 0; k < per; k++) { const i = r * per + k; rec[k] = i < data.length ? dig(sig, data[i]) : 0; } return rec; });
  const flowSig = { label: 'Flow', unit: 'l/min', physMin: -110, physMax: 260, digMin: -11000, digMax: 26000, nr: per, transducer: '1', prefilter: 'No Filter' };
  const presSig = { label: 'Pressure', unit: 'cmH20', physMin: 0, physMax: 50, digMin: 0, digMax: 5000, nr: per, transducer: '1', prefilter: 'No Filter' };
  writeEdf(`${dir}/${id}_BRF.edf`, { start: s.start, recordDuration: '60.0', signals: [flowSig], records: wave(s.flow, flowSig) });
  writeEdf(`${dir}/${id}_BRP.edf`, { start: s.start, recordDuration: '60.0', signals: [presSig], records: wave(s.pres, presSig) });
  // SAD: kein Oximeter → −1 (Sentinel)
  const pulse = { label: 'Pulse', unit: 'bpm', physMin: 18, physMax: 300, digMin: 18, digMax: 300, nr: 60, transducer: '1', prefilter: 'No Filter' };
  const sao2 = { label: 'SaO2', unit: '%', physMin: 40, physMax: 100, digMin: 40, digMax: 100, nr: 60, transducer: '2', prefilter: 'No Filter' };
  writeEdf(`${dir}/${id}_SAD.edf`, { start: s.start, recordDuration: '60.0', signals: [pulse, sao2], records: Array.from({ length: nrec }, () => new Int16Array(120).fill(-1)) });
  // EVE: Ereignisse mit Dauer
  writeAnnotations(`${dir}/${id}_EVE.edf`, s.start, [...s.events.map(e => [e.type, e.onset, e.dur]), ['Recording ends', s.durS, 0]], 20);
  // BBB: ein Record je Atemzug mit allen Werten
  const f = (v, w, d) => (d ? v.toFixed(d) : String(Math.round(v))).padStart(w, '0');
  const bb = s.breaths.map(b => [[`Trig:${b.Trig}`, `Cycle:${b.Cycle}`, `PS:${f(b.PS, 4, 1)}`, `Leak:${f(b.Leak, 3)}`, `TiVol:${f(b.TiVol, 4)}`, `MinVol:${f(b.MinVol, 4, 1)}`,
    `EPAP:${f(b.EPAP, 4, 1)}`, `RR:${f(b.RR, 2)}`, `Ti:${f(b.Ti, 5, 2)}`, `TE:${f(b.TE, 5, 2)}`, 'O2:000', `IE:${b.IE.toFixed(2)}`, `AMV:${f(b.AMV, 4, 1)}`], b.onset, 0]);
  writeAnnotations(`${dir}/${id}_BBB.edf`, s.start, [...bb, ['Recording ends', s.durS, 0]], 66);
  expected.sessions++;
  expected.breaths += s.breaths.length;
}

/* ---------------------------------------------------------------- STR.edf (Tagesrecords) */
const STR_SIGS = [
  ['onTime', 'min', 0, 1439, 0, 1439, 40], ['offTime', 'min', 0, 1439, 0, 1439, 40], ['numberOfMaskEven', '', 0, 255, 0, 255], ['maskDuration', 'min', 0, 1440, 0, 1440],
  ['operatingMode', '', 0, 5, 0, 5], ['usedMask', '', 0, 5, 0, 5], ['respRate', 'bpm', 5, 60, 5, 60], ['startPressure', 'cmH2O', 4, 20, 20, 100], ['cpapPressure', 'cmH2O', 4, 20, 20, 100],
  ['startEPAP', 'cmH2O', 2, 25, 10, 125], ['ipap', 'cmH2O', 2, 40, 10, 200], ['epap', 'cmH2O', 2, 25, 10, 125], ['ai', 'ev/h', 0, 240, 0, 2400], ['ahi', 'ev/h', 0, 240, 0, 2400],
  ['triggerRatioSpon', '%', 0, 100, 0, 200], ['cycleRatioSpont', '%', 0, 100, 0, 200], ['patientHeight', 'cm', 110, 250, 110, 250], ['alveolarMinVol', 'l', 1, 30, 10, 300],
  ['ivapsRespRate', 'bpm', 8, 30, 8, 30], ['minPressSupport', 'cmH2O', 0, 20, 0, 100], ['maxPressSupport', 'cmH2O', 0, 30, 0, 150], ['tiMin', 's', 0.1, 4, 2, 80], ['tiMax', 's', 0.1, 4, 2, 80],
  ['riseTime', 'ms', 100, 900, 100, 900], ['fallTime', 'ms', 0, 400, 0, 400], ['triggerSens', '', 0, 4, 0, 4], ['cycleSens', '', 0, 4, 0, 4], ['ti', 's', 0.1, 4, 2, 80],
  ['autoEPAPEnable', '', 0, 1, 0, 1], ['minAutoEPAP', 'cmH2O', 2, 25, 10, 125], ['maxAutoEPAP', 'cmH2O', 2, 25, 10, 125], ['hiPrsAlarmEn', '', 0, 1, 0, 1], ['hiPrsAlarm', 'cmH2O', 4, 45, 4, 45],
];
const pct = (g, unit, a, b, c, d) => ['5', 'Median', '95', 'Max'].map(q => [`${g}${q}`, unit, a, b, c, d]);
STR_SIGS.push(...pct('ie', '', 0.01, 4, 1, 400), ...pct('leak', 'l/min', 0, 120, 0, 120), ...pct('ps', 'cmH2O', 0, 30, 0, 300), ...pct('rr', 'bpm', 0, 60, 0, 60),
  ...pct('spO2', '%', 40, 100, 40, 100), ['ti5', 's', 0.1, 4, 2, 80], ['tiMedian', 's', 0.1, 4, 2, 80], ['ti95', 's', 0.1, 4, 2, 80], ['tiMaxSt', 's', 0.1, 4, 2, 80],
  ...pct('tv', 'ml', 0, 3000, 0, 3000), ...pct('mv', 'l', 0, 60, 0, 600), ...pct('va', 'l/min', 0, 30, 0, 300), ...pct('ipp', 'cmH2O', 0, 40, 0, 200), ...pct('epp', 'cmH2O', 0, 25, 0, 125));
// "spO2" + "5" ergibt im Gerät "spO25" (Label ohne Trenner) – identisch erzeugt
const strSigs = STR_SIGS.map(([label, unit, physMin, physMax, digMin, digMax, nr = 1], i) => ({ label, unit, physMin, physMax, digMin, digMax, nr, transducer: String(i + 1), prefilter: 'No Filter' }));
const sumNr = strSigs.reduce((a, s) => a + s.nr, 0);

const STAT_LIKE = /^(leak|ps\d|psM|rr\d|rrM|tv|mv|va|ipp|epp|ie\d|ieM|ti5|tiMedian|ti95|tiMaxSt|ahi|ai$|triggerRatio|cycleRatio|respRate)/;
const q = (arr, p) => { const s = arr.filter(v => v != null && isFinite(v)).sort((a, b) => a - b); if (!s.length) return null; const i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); };
const strRecords = plan.map(p => {
  const rec = new Int16Array(sumNr);
  let off = 0;
  const m = {};
  if (p.used) {
    const maskMin = p.intervals.reduce((a, iv) => a + (iv.end - iv.start) / 60000, 0);
    m.maskDuration = maskMin; m.numberOfMaskEven = p.intervals.length * 2;
    let A, H;
    if (p.detail) { A = p.ev.A; H = p.ev.H; } else { const ahi = clamp(gauss(9, 3.5), 1, 25); H = Math.round(ahi * maskMin / 60 * 0.95); A = Math.round(ahi * maskMin / 60 * 0.05); }
    m.ahi = (A + H) / (maskMin / 60); m.ai = A / (maskMin / 60);
    const br = p.detail ? p.breaths : null;
    const series = (k, f) => (br ? br.map(f) : null);
    const stat4 = (g, gen, f) => { const s = series(g, f)?.filter(v => v != null); const vals = s ? [q(s, 0.05), q(s, 0.5), q(s, 0.95), Math.max(...s)] : gen(); ['5', 'Median', '95', 'Max'].forEach((x, i) => { m[`${g}${x}`] = vals[i]; }); };
    const synth = (med, sd, lo, hi) => () => { const md = clamp(gauss(med, sd), lo, hi); return [md * 0.8, md, md * 1.25, md * 1.45]; };
    stat4('leak', () => { const md = clamp(gauss(2.5, 1.5), 0, 20); return [0, md, clamp(md + gauss(9, 5), md, 60), clamp(md + gauss(25, 8), md, 100)]; }, b => b.Leak);
    stat4('ps', synth(5.5, 0.8, 3, 10), b => b.PS);
    stat4('rr', synth(15, 0.8, 10, 22), b => b.RR || null);
    stat4('tv', synth(515, 25, 300, 800), b => b.TiVol);
    stat4('mv', synth(7.6, 0.5, 4, 12), b => b.MinVol);
    stat4('va', synth(5.2, 0.35, 3, 9), b => b.AMV);
    stat4('ipp', synth(14, 1, 9, 20), b => b.EPAP + b.PS);
    stat4('epp', synth(8.8, 0.7, 5, 11), b => b.EPAP);
    stat4('ie', synth(0.55, 0.05, 0.3, 1), b => b.IE);
    ['5', 'Median', '95'].forEach((x, i) => { m[`ti${x}`] = br ? q(br.map(b => b.Ti), [0.05, 0.5, 0.95][i]) : [1.05, 1.3, 1.55][i]; });
    m.tiMaxSt = br ? Math.max(...br.map(b => b.Ti)) : 1.6;
    m.triggerRatioSpon = br ? 100 * br.filter(b => b.Trig === 1).length / br.length : clamp(gauss(89, 3), 70, 99);
    m.cycleRatioSpont = br ? 100 * br.filter(b => b.Cycle === 1).length / br.length : clamp(gauss(86, 4), 70, 99);
    m.respRate = Math.round(m.rrMedian);
    // Nutzungsintervalle in Minuten ab Fensterbeginn (12:00)
    p.intervals.forEach((iv, k) => { rec[k] = Math.round((iv.start - p.windowStart) / 60000); rec[40 + k] = Math.round((iv.end - p.windowStart) / 60000); });
    expected.usedDays++;
    if (p.detail) { expected.detailDays.push(p.key); expected.events.A += A; expected.events.H += H; expected.ahiByDay[p.key] = round(m.ahi, 1); }
  } else { m.maskDuration = 0; m.numberOfMaskEven = 0; }
  // Einstellungen (an jedem Tag)
  Object.assign(m, { operatingMode: 4, usedMask: 3, startPressure: 4, cpapPressure: 10, startEPAP: 5, ipap: SET.ipapMax, epap: SET.epapMin, alveolarMinVol: SET.targetVa,
    ivapsRespRate: SET.backupRate, minPressSupport: SET.psMin, maxPressSupport: SET.psMax, tiMin: SET.tiMin, tiMax: SET.tiMax, riseTime: SET.riseMs, fallTime: SET.fallMs,
    triggerSens: 2, cycleSens: 2, ti: 1.2, autoEPAPEnable: 1, minAutoEPAP: SET.epapMin, maxAutoEPAP: SET.epapMax, hiPrsAlarmEn: 1, hiPrsAlarm: 30, patientHeight: null });
  off = 80;
  for (const sig of strSigs.slice(2)) {
    if (/^spO2/.test(sig.label)) rec[off] = 255;                     // kein Oximeter: Sentinel wie im Gerät
    else if (!p.used && STAT_LIKE.test(sig.label)) rec[off] = sig.digMin - 1;   // ungenutzter Tag: keine Statistik
    else rec[off] = dig(sig, m[sig.label]);
    off += sig.nr;
  }
  return rec;
});
writeEdf('STR.edf', { start: plan[0].windowStart, recordDuration: 86400, signals: strSigs, records: strRecords });

/* ---------------------------------------------------------------- SCH/SEV/AEV */
const schStart = FIRST_DAY - 86400000 + 18 * 3600000;
const chg = FIRST_DAY + 20 * 86400000 + 10 * 3600000;
writeAnnotations('SCH.edf', schStart, [
  ['IPAP:18.0:20.0', (chg - schStart) / 1000, 0], ['PEEP:5.0:5.0', (chg - schStart) / 1000, 0], ['Pressure_Support:4.0:3.0', (chg - schStart) / 1000, 0],
  ['Breath_Rise_Time:200:300', (chg - schStart) / 1000 + 5, 0], ['Ti_min:0.6:0.5', (chg - schStart) / 1000 + 5, 0],
], 50);
const sevStart = sessions[0].start;
const sev = [];
for (const s of sessions) { sev.push(['Mask_On', Math.round((s.start - sevStart) / 1000), 0], ['Mask_Off', Math.round((s.start - sevStart) / 1000 + s.durS), 0]); }
writeAnnotations('SEV.edf', sevStart, sev, 50);
const aevStart = FIRST_DAY + 3 * 86400000 + 8 * 3600000;
writeAnnotations('AEV.edf', aevStart, [['Internal_Battery_Use_On_():0.00', 0, 0], ['Internal_Battery_Use_Off_():0.00', 14, 0]], 50);

/* ---------------------------------------------------------------- .tgt */
writeTgt('Identification.tgt', [['FGT', '22_STELLAR_150V4'], ['PNA', 'Stellar_150'], ['SID', 'SX000-0000'], ['SRN', SERIAL], ['MID', '1B'], ['VID', '9']]);
writeTgt('SETTINGS/SettingsTargetInfo.tgt', [['SRN', SERIAL], ['VID', '9']]);
writeTgt('SETTINGS/SettingsCommonInfo.tgt', [['WPP', 0], ['SST', 0], ['SCF', 1], ['LAN', 1], ['W24', 1], ['WSS', 1], ['FLD', 1], ['AEA', 1], ['YAA', 1], ['RTX', 'Demo'], ['WP1', 'Prog_1'], ['WP2', 'Prog_2']]);
const prog = (ipap, ps) => [['MOP', 4], ['MSK', 3], ['IPP', hex(ipap / 0.2)], ['RMP', 0], ['ALV', 1], ['RRT', hex(SET.backupRate - 2)], ['ITT', hex(1.2 / 0.05)], ['ITX', hex(SET.tiMax / 0.05)],
  ['SPT', hex(ps / 0.2)], ['EPP', hex(SET.epapMin / 0.2)], ['VTS', 2], ['VCS', 2], ['ITN', hex(SET.tiMin / 0.05)], ['EPS', hex(5 / 0.2)], ['RST', hex(SET.riseMs)], ['WFT', hex(SET.fallMs)],
  ['IBR', hex(SET.backupRate)], ['WMV', hex(SET.targetVa / 0.1)], ['WPM', hex(SET.psMin / 0.2)], ['WPA', hex(SET.psMax / 0.2)], ['AEE', 1], ['MAP', hex(SET.epapMin / 0.2)], ['XAP', hex(SET.epapMax / 0.2)],
  ['IPC', hex(10 / 0.2)], ['STP', hex(4 / 0.2)], ['HPA', hex(30)], ['NVM', 1]];
writeTgt('SETTINGS/SettingsInfo.tgt', prog(SET.ipapMax, SET.psMin));
writeTgt('SETTINGS/SettingsInfo2.tgt', prog(18, 4));

/* ---------------------------------------------------------------- ERRORLOG */
const line = s => s.padEnd(98, ' ') + '\r\n';
const last = sessions[sessions.length - 1].start;
const fmtLog = ms => `${D(ms).getUTCFullYear()}-${pad(D(ms).getUTCMonth() + 1)}-${pad(D(ms).getUTCDate())}_${pad(D(ms).getUTCHours())}-${pad(D(ms).getUTCMinutes())}-${pad(D(ms).getUTCSeconds())}`;
const logLines = [line('400 END (Line used by the Ringbuffer)'), line(`${fmtLog(FIRST_DAY + 5 * 86400000)} TE VAMAIN DEMO_ENTRY_SD_CARD_INSERTED`),
  line(`${fmtLog(last - 3600000)} TE VAMAIN DEMO_ENTRY_SETTINGS_SAVED`)];
while (logLines.length < 1000) logLines.push(line(''));
writeFile('ERRORLOG/errorLog.txt', Buffer.from(logLines.join(''), 'latin1'));
writeFile('ERRORLOG/errorLogOneShot.txt', Buffer.from(' '.repeat(10000), 'latin1'));
writeFile('ERRORLOG/fsversion.txt', Buffer.from('FS000-1204', 'latin1'));

writeFile('README.txt', Buffer.from(
  'SYNTHETIC DEMO DATA / SYNTHETISCHE DEMODATEN\r\n\r\n'
  + 'Generated by tools/make-demo-data.js (astralAPNOE). All values are invented. No real patient data.\r\n'
  + 'Erzeugt von tools/make-demo-data.js (astralAPNOE). Alle Werte sind erfunden. Keine echten Patientendaten.\r\n', 'latin1'));
expected.files = fileCount;
expected.period = { from: plan[0].key, to: plan[plan.length - 1].key };
// Sollwerte liegen bei den Tests, nicht im Datenordner (der Parser soll nur Gerätedateien sehen)
const EXP = path.join(__dirname, '..', 'tests', 'demo-expected.json');
if (!process.argv[2]) fs.writeFileSync(EXP, JSON.stringify(expected, null, 2) + '\n');
const size = (function du(p) { return fs.statSync(p).isDirectory() ? fs.readdirSync(p).reduce((a, f) => a + du(path.join(p, f)), 0) : fs.statSync(p).size; })(OUT);
console.log(`Demodaten: ${OUT}\n  ${expected.files} Dateien, ${(size / 1e6).toFixed(1)} MB, ${expected.sessions} Sessions, ${expected.breaths} Atemzüge, ${expected.events.A} A + ${expected.events.H} H, ${expected.usedDays}/${DAYS} Tage genutzt`);
