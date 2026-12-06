#!/usr/bin/env node
/* SPDX-License-Identifier: Unlicense
 * Tests gegen die synthetischen Demodaten (demo-data/, erzeugt von tools/make-demo-data.js).
 * Prüft Parser, Statistik, Exporte (inkl. Herkunftsangabe), Datenschutz-Standards, Übersetzungen
 * und dass der App-Code keine Netzwerkzugriffe enthält.
 *   node tests/run-tests.js            (oder: npm test)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { ROOT, loadApp, walk, checker } = require('./load-app.js');

const DATA = path.join(ROOT, 'demo-data');
const EXP = JSON.parse(fs.readFileSync(path.join(__dirname, 'demo-expected.json'), 'utf8'));
const RM = loadApp();
const { check, done } = checker();

(async () => {
  const t0 = Date.now();
  const M = await RM.parser.resmed.load(walk(DATA));
  console.log(`== Parser (${Date.now() - t0} ms)`);
  check('alle Dateien erkannt', M.files.total === EXP.files, `${M.files.total}/${EXP.files}`);
  check('keine Fehler/Warnungen beim Import', M.warnings.length === 0, M.warnings.map(w => RM.i18n.t(w.msg, w.params)).join(' | '));
  check('Strukturprüfung aller Dateien ok', M.integrity.every(i => i.structure === 'ok'));
  check('tgt-CRC32 ok', M.integrity.filter(i => i.kind === 'tgt').every(i => i.crc === 'ok'));
  check('Sessions', M.sessions.length === EXP.sessions, M.sessions.length);
  check('Tage (STR)', M.days.size === EXP.days, M.days.size);
  check('genutzte Tage', [...M.days.values()].filter(d => d.stats.used).length === EXP.usedDays);
  const ev = M.sessions.flatMap(s => s.events);
  check('Apnoen (A)', ev.filter(e => e.code === 'A').length === EXP.events.A);
  check('Hypopnoen (H)', ev.filter(e => e.code === 'H').length === EXP.events.H);
  check('Apnoe-Dauern 10–18 s', ev.filter(e => e.code === 'A').every(e => e.durationS >= 10 && e.durationS <= 18));
  check('Atemzüge', M.sessions.reduce((a, s) => a + s.breaths.n, 0) === EXP.breaths);
  check('Sessionende aus EVE', M.sessions.every(s => s.endSource === 'EVE'));
  check('Nacht mit zwei Sessions', [...M.days.values()].some(d => d.sessions.length === 2));
  check('AHI-Selbsttest an allen Detailtagen', M.selfTest.days === EXP.detailDays.length && M.selfTest.ok === M.selfTest.days, JSON.stringify(M.selfTest));
  for (const [k, ahi] of Object.entries(EXP.ahiByDay)) check(`AHI ${k} = ${ahi}`, Math.abs(M.days.get(k).stats.ahi - ahi) < 0.06, M.days.get(k).stats.ahi);
  check('kein Oximeter → SpO₂ leer', M.sessions.every(s => !s.oximetry.available));
  check('Einstellungsverlauf (SCH)', M.settings.history.length === 5);
  check('Programme Prog_1/Prog_2 (iVAPS)', M.settings.programs.map(p => p.mode).join() === 'iVAPS,iVAPS');

  const w = await RM.parser.resmed.loadWaveforms(M.sessions[0]);
  const n0 = M.sessions[0].durationS * 25;
  check('Wellenformen Flow/Pressure 25 Hz, auf Sessionende gekürzt', w.Flow.rate === 25 && w.Pressure && w.Flow.data.length >= n0 && w.Flow.data.length <= n0 + 1, w.Flow.data.length);

  console.log('== Stundenfenster (Detail-Tagesbericht)');
  const HW = RM.analytics.hours.hourWindows;
  const HM = h => h * 3600000;
  const w1 = HW([{ start: HM(22) + 10 * 60000, end: HM(23) + 5 * 60000 }]);
  check('Session über Stundengrenze → zwei Fenster', w1.length === 2 && w1[0].a === 22 * 3600 && w1[0].b === 23 * 3600 && w1[1].a === 23 * 3600 && w1[1].b === 24 * 3600, JSON.stringify(w1));
  check('Session endet exakt zur vollen Stunde → keine Leerstunde', HW([{ start: HM(22), end: HM(23) }]).length === 1);
  const w2 = HW([{ start: HM(22) + 5 * 60000, end: HM(22) + 20 * 60000 }, { start: HM(22) + 40 * 60000, end: HM(23) + 2 * 60000 }]);
  check('zwei Sessions in derselben Stunde → gemeinsames Fenster', w2.length === 2, JSON.stringify(w2));
  const detDay = [...M.days.values()].find(d => d.sessions.length && d.stats.detail);
  const wins = HW(detDay.sessions);
  check('Stundenfenster am Detailtag: sortiert, volle Stunden', wins.length > 0 && wins.every((w, i) => w.b - w.a === 3600 && w.a % 3600 === 0 && (!i || w.a > wins[i - 1].a)));
  check('jede Session des Detailtags schneidet mindestens ein Fenster', detDay.sessions.every(s => wins.some(w => w.a < s.end / 1000 && s.start / 1000 < w.b)));

  console.log('== Exporte');
  const days = [...M.days.values()];
  const A = RM.APP;
  const sig = s => s.includes(A.name) && s.includes(A.version) && s.includes(A.repo);
  const csv = RM.exporters.oscarCsv.build(M, days, { excluded: [] });
  check('OSCAR Summary: Kopf unverändert + Herkunftszeile', csv.summary.startsWith('Date,Session Count,Start,End,Total Time,AHI') && sig(csv.summary));
  check('OSCAR Summary: eine Zeile je genutztem Tag', csv.summary.trim().split('\r\n').length === EXP.usedDays + 2);
  check('OSCAR Details: eine Zeile je Ereignis', csv.details.trim().split('\r\n').length === ev.length + 2);
  check('OSCAR Sessions mit Herkunft', sig(csv.sessions) && sig(csv.details));
  const json = RM.exporters.stats.toJSON(M, days);
  const J = JSON.parse(json);
  check('JSON: generator mit Name/Version/Repo', J.generator.name === A.name && J.generator.version === A.version && J.generator.repository === A.repo);
  check('JSON: ohne Seriennummer (Standard)', !json.includes(EXP.serial) && J.device.serial === null);
  check('JSON: mit Seriennummer nur auf Wunsch', RM.exporters.stats.toJSON(M, days, { includeSerial: true }).includes(EXP.serial));
  const scsv = RM.exporters.stats.toCsv(M, days);
  check('Statistik-CSV: Herkunftszeile + eine Zeile je Tag', sig(scsv.split('\r\n')[0]) && scsv.trim().split('\r\n').length === EXP.days + 2);
  const md = RM.exporters.stats.toMarkdown(M, days);
  check('Markdown: Herkunft, ohne SN', sig(md) && !md.includes(EXP.serial));
  check('Markdown: Haftungs-/Gesundheitshinweis', /kein Medizinprodukt/i.test(md));
  for (const f of ['oscar-csv.js', 'stats-export.js', 'pdf.js', 'pdf-hourly.js']) {
    const src = fs.readFileSync(path.join(ROOT, 'js/exporters', f), 'utf8');
    check(`${f} nutzt RM.APP (Name/Version/Repo)`, /RM\.APP|A\.repo|signature\(\)/.test(src));
  }

  console.log('== Englisch');
  RM.i18n.setLang('en');
  const mdEn = RM.exporters.stats.toMarkdown(M, days);
  check('Markdown englisch', mdEn.includes('Therapy report') && mdEn.includes('Created with') && !mdEn.includes('Tageswerte'));
  check('Datum englisch (ISO)', RM.util.fmtDayKey('2025-06-30') === '2025-06-30' && RM.util.fmtNum(1.5) === '1.5');
  check('Parser-Meldungen übersetzbar', RM.i18n.t('Session unvollständig – fehlend: {f}', { f: 'BRP' }) === 'Session incomplete – missing: BRP');
  RM.i18n.setLang('de');

  console.log('== Übersetzungen (DE-Schlüssel → EN)');
  const en = RM.i18nDicts.en;
  const files = [];
  (function scan(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) scan(p); else if (p.endsWith('.js') && !p.includes(`${path.sep}i18n${path.sep}`)) files.push(p); } })(path.join(ROOT, 'js'));
  const keys = new Set();
  const re = /\b(?:t|msg|M|RM\.i18n\.t|RM\.i18n\.msg)\(\s*'((?:[^'\\]|\\.)+)'/g;
  for (const f of files) { const src = fs.readFileSync(f, 'utf8'); let m; while ((m = re.exec(src))) keys.add(m[1].replace(/\\'/g, "'")); }
  // Archiv: Meldungen des Prüfberichts und Fehlermeldungen, die übersetzt angezeigt werden
  const reArch = /\b(?:block|note|new Error)\(\s*'((?:[^'\\]|\\.)+)'|\bconfirm\(\s*'[^']*',\s*'((?:[^'\\]|\\.)+)'/g;
  for (const f of files.filter(f => f.includes(`${path.sep}archive${path.sep}`))) { const src = fs.readFileSync(f, 'utf8'); let m; while ((m = reArch.exec(src))) keys.add((m[1] || m[2]).replace(/\\'/g, "'")); }
  // Tabellen-/Dialogbeschriftungen in Arrays: ['…', …] werden per t() gerendert
  for (const f of files.filter(f => /views[\\/](archive|table)\.js$/.test(f))) { const src = fs.readFileSync(f, 'utf8'); for (const m of src.matchAll(/(?:label|caption): '((?:[^'\\]|\\.)+)'/g)) keys.add(m[1]); }
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  for (const m of html.matchAll(/<(\w+)[^>]*\bdata-i18n\b(?:="([^"]*)")?[^>]*>([^<]*)<\/\1>/g)) keys.add(m[2] || m[3].replace(/\s+/g, ' ').trim().replace(/&amp;/g, '&'));
  for (const m of html.matchAll(/(aria-label|title)="([^"]+)"[^>]*data-i18n-attr/g)) keys.add(m[2]);
  // indirekte Schlüssel: Registry, Parser-Labels, Warnungen
  const ctxKeys = [...RM.parser.tgt.MAPPING ? Object.values(RM.parser.tgt.MAPPING).map(m => m.label) : [], ...Object.values(RM.parser.resmed.EVENT_TYPES).map(e => e.label)];
  ctxKeys.forEach(k => keys.add(k));
  for (const w of M.warnings) if (typeof w.msg === 'string') keys.add(w.msg);
  const missing = [...keys].filter(k => k && /[A-Za-zÄÖÜäöüß]{2}/.test(k) && !(k in en) && !Object.values(en).includes(k));
  check(`alle ${keys.size} Texte haben eine englische Übersetzung`, missing.length === 0, missing.length);
  if (missing.length) console.log(missing.map(k => `      FEHLT: ${k}`).join('\n'));

  console.log('== Sicherheit / Datenschutz');
  const appCode = files.map(f => fs.readFileSync(f, 'utf8')).join('\n') + html;
  check('keine Netzwerk-APIs im App-Code', !/\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|importScripts/.test(appCode));
  check('keine externen URLs außer Repo-Link', [...appCode.matchAll(/https?:\/\/[^\s'"`)<]+/g)].every(m => m[0].startsWith(A.repo)));
  check('CSP sperrt Netzwerk (connect-src none)', /connect-src 'none'/.test(html));
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  check('Version package.json = js/core/version.js', pkg.version === A.version);
  check('CHANGELOG enthält die Version', fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8').includes(`## [${A.version}]`));
  // Desktop-Verpackung (electron-builder): Die Whitelist in package.json packt den Arbeitsbaum,
  // nicht den Git-Stand – sie darf keine Ordner mit echten Daten einfangen.
  const bFiles = (pkg.build && pkg.build.files || []).map(String);
  const bad = bFiles.filter(f => /^(\*\*\/\*|\*|\.)$/.test(f) || /^(resmed|tests|tools|demo-data|demo-data-parts)(\/|$)/.test(f) || /^docs\/(?!screenshots\/\*\*\/\*$)/.test(f));
  check('Desktop-Paket: nur die Whitelist, keine Rohdaten', bFiles.length > 0 && bad.length === 0, bad.join(', '));
  // Landingpage (site/, GitHub Pages): keine externen Ressourcen, kein Netzwerk, Links nur ins Repo
  const siteDir = path.join(ROOT, 'site');
  const siteCode = fs.readdirSync(siteDir).filter(f => /\.(html|css|js)$/.test(f)).map(f => fs.readFileSync(path.join(siteDir, f), 'utf8')).join('\n');
  check('Landingpage: keine Netzwerk-APIs', !/\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|importScripts/.test(siteCode));
  check('Landingpage: keine externen URLs außer Repo', [...siteCode.matchAll(/https?:\/\/[^\s'"`)<]+/g)].every(m => m[0].startsWith(A.repo)));
  check('Landingpage: CSP sperrt Netzwerk', /connect-src 'none'/.test(siteCode));
  const siteHtml = fs.readFileSync(path.join(siteDir, 'index.html'), 'utf8');
  const unpaired = [...siteHtml.matchAll(/data-l="(de|en)"/g)].reduce((n, m) => n + (m[1] === 'de' ? 1 : -1), 0);
  check('Landingpage: jeder deutsche Text hat ein englisches Gegenstück', unpaired === 0, unpaired);
  done();
})().catch(e => { console.error(e); process.exit(1); });
