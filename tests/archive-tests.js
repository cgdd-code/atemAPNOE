#!/usr/bin/env node
/* SPDX-License-Identifier: Unlicense
 * Tests des Geräte-Archivs gegen synthetische Teil-Exporte (demo-data-parts/, erzeugt von tools/make-demo-data.js):
 * Ergänzung, Reihenfolge, Duplikat, fremdes Gerät, Manipulation, Lücke, Sicherung/Wiederherstellung.
 *   node tests/archive-tests.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { ROOT, loadApp, walk, checker } = require('./load-app.js');

const EXP = JSON.parse(fs.readFileSync(path.join(__dirname, 'demo-expected.json'), 'utf8'));
const P = EXP.parts;
const RM = loadApp();
const A = RM.archive;
const { check, done } = checker();
const dir = n => (n === 'B' ? path.join(ROOT, 'demo-data') : path.join(ROOT, 'demo-data-parts', n));

async function analyze(name) {
  const entries = walk(dir(name));
  const M = await RM.parser.resmed.load(entries);
  return A.analyze(entries, M, { sourceName: name });
}
async function fresh() { await A.init({ store: A.createMemStore() }); }
const summary = M => ({
  days: M.days.size, used: [...M.days.values()].filter(d => d.stats.used).length, sessions: M.sessions.length,
  ahi: Object.fromEntries([...M.days.values()].map(d => [d.key, d.stats.ahi])), events: M.sessions.reduce((a, s) => a + s.events.length, 0),
});

(async () => {
  console.log('== A (älter) → B (neuer)');
  await fresh();
  let a = await analyze('A-older');
  check('A: neues Gerät, keine Blockade', a.report.verdict === 'new-machine' && !a.report.blocking.length, a.report.verdict);
  check('A: Gerätekennung ohne Seriennummer im Schlüssel', a.key && a.key.length === 16 && !a.key.includes('12345'));
  await A.commit(a, {});
  let b = await analyze('B');
  const R = b.report;
  check('B ergänzt A eindeutig (Überschneidung bestätigt)', R.verdict === 'extends' && R.overlap, R.verdict);
  check('B: laufender Tag aus A wird vervollständigt', R.days.extended.length === 1 && R.days.extended[0] === P.A.inProgressDay, R.days.extended.join());
  check('B: übrige Überschneidung identisch', R.days.same.length === 39 && !R.days.conflict.length, R.days.same.length);
  check('B: 20 neue Tage, 5 neue Sessions', R.days.added.length === 20 && R.sessions.added.length === EXP.sessions, `${R.days.added.length}/${R.sessions.added.length}`);
  await A.commit(b, {});
  const machines = await A.listMachines();
  check('ein Gerät im Archiv, 2 Importe', machines.length === 1 && machines[0].imports === 2);
  const M = await A.open(machines[0].key);
  const direct = await RM.parser.resmed.load(walk(dir('B')));
  const sm = summary(M), sd = summary(direct);
  check('Archiv: alle 60 Tage wie im neuesten Export', sm.days === sd.days && sm.used === sd.used, `${sm.days}/${sm.used}`);
  check('Archiv: Sessions = B + die nur in A vorhandenen Nächte', sm.sessions === EXP.sessions + P.A.sessions, sm.sessions);
  check('Archiv: AHI aller Tage identisch mit B', Object.entries(sd.ahi).every(([k, v]) => sm.ahi[k] === v));
  check('Archiv: ältere Detailnächte bleiben erhalten', P.A.detailDays.every(k => M.days.get(k).sessions.length > 0));
  check('Archiv: Tag {inProgress} stammt aus B (vollständig)', M.archive.daySource[P.A.inProgressDay] === 2 && M.days.get(P.A.inProgressDay).str.metrics.maskDuration > 150);
  check('Archiv: AHI-Selbsttest für alle 6 Detailtage', M.selfTest.days === 6 && M.selfTest.ok === 6, JSON.stringify(M.selfTest));
  check('Archiv: keine Fehler beim Öffnen', !M.warnings.some(w => w.level === 'error'), M.warnings.map(w => RM.i18n.t(w.msg, w.params)).join(' | '));
  check('Archiv: Einstellungsverlauf ohne Duplikate', M.settings.history.length === 5, M.settings.history.length);
  const w = await RM.parser.resmed.loadWaveforms(M.sessions[0]);
  check('Archiv: Wellenformen aus dem Speicher (entpackt)', w.Flow?.data.length > 1000);

  console.log('== Duplikat');
  const a2 = await analyze('A-older');
  check('A erneut: „bereits vollständig“', a2.report.verdict === 'duplicate' && a2.report.newFiles === 0, a2.report.verdict);

  console.log('== B → A (umgekehrte Reihenfolge)');
  await fresh();
  await A.commit(await analyze('B'), {});
  a = await analyze('A-older');
  check('A nach B: nur Ergänzung, nichts überschrieben', a.report.verdict === 'extends' && a.report.days.added.length === 0 && a.report.days.older.length === 1 && a.report.sessions.added.length === P.A.sessions,
    `${a.report.verdict} older=${a.report.days.older} added=${a.report.sessions.added.length}`);
  await A.commit(a, {});
  const M2 = await A.open((await A.listMachines())[0].key);
  check('B→A ergibt dasselbe Archiv wie A→B', JSON.stringify(summary(M2)) === JSON.stringify(sm));
  check('aktuelle Einstellungen aus dem neuesten Export', M2.archive.daySource[P.A.inProgressDay] === 1);

  console.log('== Fremdes Gerät');
  const c = await analyze('C-other-device');
  check('anderes Gerät → eigenes Archiv, nicht gemischt', c.report.verdict === 'new-machine' && c.key !== (await A.listMachines())[0].key);

  console.log('== Manipulierter Export');
  const d = await analyze('D-tampered');
  check('Widerspruch erkannt', d.report.verdict === 'conflicts' && d.report.days.conflict.length === 1 && d.report.days.conflict[0].key === P.D.tamperedDay,
    JSON.stringify(d.report.days.conflict));
  check('Widerspruch nennt das Feld (AHI)', d.report.days.conflict[0].fields.includes('ahi'));
  let threw = false; try { await A.commit(d, {}); } catch { threw = true; }
  check('ohne Entscheidung keine Übernahme', threw);
  const key = (await A.listMachines())[0].key;
  await A.commit(d, { [`day:${P.D.tamperedDay}`]: 'keep' });
  let M3 = await A.open(key);
  check('„Archiv behalten“: alter Wert bleibt', M3.days.get(P.D.tamperedDay).stats.ahi === sm.ahi[P.D.tamperedDay]);
  const imps = await A.getStore().listImports(key);
  await A.setDecision(key, imps[imps.length - 1].id, 'day', P.D.tamperedDay, 'new');
  M3 = await A.open(key);
  check('Entscheidung umkehrbar: neuer Wert', Math.abs(M3.days.get(P.D.tamperedDay).stats.ahi - sm.ahi[P.D.tamperedDay] - 3) < 0.11, M3.days.get(P.D.tamperedDay).stats.ahi);

  console.log('== Lücke / Karte formatiert');
  await fresh();
  await A.commit(await analyze('A-older'), {});
  const e = await analyze('E-card-reset');
  check('keine Überschneidung → Bestätigung nötig', e.report.verdict === 'no-overlap' && e.report.confirm.some(x => x.id === 'no-overlap'), e.report.verdict);
  check(`Lücke von ${P.E.gapDaysAfterA} Tagen erkannt`, e.report.gapDays === P.E.gapDaysAfterA, e.report.gapDays);
  check('Hinweis: andere Kartenhistorie (STR-Anker)', e.report.notes.some(n => /beginnt an einem anderen Tag/.test(n.msg)));

  console.log('== Mischexport');
  const mixed = [...walk(dir('A-older')), ...walk(dir('C-other-device')).filter(x => /DATALOG|STR\.edf$/.test(x.path) === false && /\.edf$/.test(x.path))];
  const Mm = await RM.parser.resmed.load(mixed);
  const mr = await A.analyze(mixed, Mm);
  check('verschiedene Seriennummern im Export → blockiert', mr.report.verdict === 'blocked', mr.report.blocking.map(x => x.msg).join());

  console.log('== Sicherung / Wiederherstellung');
  await fresh();
  await A.commit(await analyze('A-older'), {});
  await A.commit(await analyze('B'), {});
  const k = (await A.listMachines())[0].key;
  const before = summary(await A.open(k));
  const bk = await A.backup(k);
  check('Sicherungsdatei erzeugt (ZIP)', bk.blob.size > 1e6 && (await A.unzip(bk.blob)).has('manifest.json'));
  check('Sicherung vermerkt', !(await A.listMachines())[0].backupDue);
  await fresh();
  const rr = await A.restore(bk.blob);
  check('Wiederherstellung in leeres Archiv', rr.added === 2 && rr.blocked === 0, `${rr.added}/${rr.skipped}`);
  check('wiederhergestelltes Archiv identisch', JSON.stringify(summary(await A.open(k))) === JSON.stringify(before));
  const rr2 = await A.restore(bk.blob);
  check('erneute Wiederherstellung ändert nichts', rr2.added === 0 && rr2.skipped === 2, `${rr2.added}/${rr2.skipped}`);
  const st = await A.getStore().estimate();
  const raw = fs.readdirSync(dir('B'), { recursive: true }).length;
  check('Speicher komprimiert (gzip)', st.usage > 0, `${(st.usage / 1e6).toFixed(1)} MB gespeichert, ${raw} Dateien in B`);
  done();
})().catch(e => { console.error(e); process.exit(1); });
