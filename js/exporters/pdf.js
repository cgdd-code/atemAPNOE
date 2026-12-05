/* SPDX-License-Identifier: Unlicense
 * PDF-Therapiebericht mit jsPDF (lokal in vendor/, MIT). Enthält KPI-Tabellen, die Charts der aktiven
 * Ansicht als Bilder (in Bildschirmauflösung × devicePixelRatio), Tageswerte und die Einstellungen.
 * Standardschrift Helvetica (WinAnsi): Zeichen außerhalb von Latin-1 werden ersetzt.
 */
(function (g) {
  'use strict';
  const RM = g.RM;
  const U = RM.util;
  const t = (s, p) => RM.i18n.t(s, p);

  const T = s => String(s ?? '').replace(/₂/g, '2').replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/[•·]/g, '·')
    .replace(/→/g, '->').replace(/✓/g, 'ok').replace(/⚠/g, '!').replace(/[^\x00-\xFF–—„“”‚‘’…€]/g, '?');

  function hexToRgb(h) { const m = /^#?([0-9a-f]{6})$/i.exec(h || ''); if (!m) return [120, 120, 120]; const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255]; }

  async function generate({ model: M, days, selectedDay, images, viewTitle, includeSerial = false, includeHealth = false }) {
    const { jsPDF } = g.jspdf;
    const A = RM.APP;
    const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
    doc.setProperties({ title: T(`${t('Therapiebericht')} – ${A.name}`), subject: T(t('Auswertung Heimbeatmung')), creator: T(A.signature()), author: '', keywords: A.repo });
    const W = 210, H = 297, ML = 14, MR = 14, CW = W - ML - MR, TOP = 16, BOTTOM = 282;
    let y = TOP;
    const ensure = h => { if (y + h > BOTTOM) { doc.addPage(); y = TOP; } };
    const text = (s, x, yy, opts) => doc.text(T(s), x, yy, opts);
    const h2 = s => { ensure(14); y += 3; doc.setFont('helvetica', 'bold'); doc.setFontSize(12.5); text(s, ML, y); y += 2; doc.setDrawColor(200); doc.line(ML, y, W - MR, y); y += 5; doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); };

    // ---- Titel
    doc.setFont('helvetica', 'bold'); doc.setFontSize(18);
    text(`${t('Therapiebericht')} – ${A.name}`, ML, y); y += 7;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(80);
    const r = RM.analytics.stats.rangeStats(days.map(d => d.stats));
    const period = days.length ? `${U.fmtDayKey(days[0].key)} – ${U.fmtDayKey(days[days.length - 1].key)} (${t('{n} Tage', { n: days.length })})` : '–';
    const lines = [
      `${t('Gerät')}: ${(M.device.product || '–').replace(/_/g, ' ')} (${M.device.model || '–'}) · ${t('Seriennummer')}: ${includeSerial ? M.device.serial : U.maskSerial(M.device.serial, '*')}`,
      `${t('Zeitraum')}: ${period} · ${t('Ansicht')}: ${viewTitle}`,
      `${t('Erstellt')}: ${RM.util.fmtNow()} · ${t('Zeitangaben in Gerätezeit (Zeitzone unbekannt)')} · ${t('lokal im Browser erzeugt')}`,
    ];
    for (const l of lines) { text(l, ML, y); y += 4.6; }
    text(`${t('Erstellt mit')} ${A.name} ${A.version} – `, ML, y);
    doc.setTextColor(30, 90, 200); doc.textWithLink(A.repo, ML + doc.getTextWidth(T(`${t('Erstellt mit')} ${A.name} ${A.version} – `)), y, { url: A.repo }); doc.setTextColor(80); y += 4.6;
    doc.setTextColor(0);
    y += 2;

    // ---- KPI-Tabelle (zweispaltig)
    const kvTable = (rows) => {
      const colW = CW / 2, rowH = 6;
      for (let i = 0; i < rows.length; i += 2) {
        ensure(rowH);
        for (let j = 0; j < 2; j++) {
          const rr = rows[i + j];
          if (!rr) continue;
          const x = ML + j * colW;
          doc.setFillColor(245, 246, 248); doc.rect(x, y - 4.2, colW - 2, rowH - 0.6, 'F');
          doc.setTextColor(90); text(t(rr[0]), x + 2, y);
          doc.setTextColor(0); doc.setFont('helvetica', 'bold'); text(rr[1], x + colW - 4, y, { align: 'right' }); doc.setFont('helvetica', 'normal');
        }
        y += rowH;
      }
      y += 2;
    };
    const f = (v, d = 1) => U.fmtNum(v, d);
    h2(t('Zusammenfassung des Zeitraums'));
    kvTable([
      ['Tage mit Nutzung', t('{a} von {b}', { a: r.daysUsed, b: r.days })],
      ['Tage >= 4 h', `${r.daysOver4h} (${f(r.compliancePct, 0)} %)`],
      ['Ø Nutzung (genutzte Tage)', U.fmtHM(r.avgUsageUsedS)],
      ['Ø Nutzung (alle Tage)', U.fmtHM(r.avgUsageAllS)],
      ['AHI (gewichtet)', `${f(r.ahi, 2)} /h`],
      ['AI (gewichtet)', `${f(r.ai, 2)} /h`],
      ['IPAP Median / 95 %', `${f(r.ipapMedian)} / ${f(r.ipap95)} cmH2O`],
      ['EPAP Median / 95 %', `${f(r.epapMedian)} / ${f(r.epap95)} cmH2O`],
      ['Leckage Median / 95 %', `${f(r.leakMedian)} / ${f(r.leak95)} l/min`],
      ['Minutenvolumen (Median)', `${f(r.mvMedian)} l/min`],
      ['Atemzugvolumen (Median)', `${f(r.tvMedian, 0)} ml`],
      ['Atemfrequenz (Median)', `${f(r.rrMedian, 0)} /min`],
    ]);

    const day = selectedDay ? M.days.get(selectedDay) : null;
    if (day) {
      const s = day.stats;
      h2(`${t('Gewählte Nacht')}: ${U.fmtWeekday(day.key)} ${U.fmtDayKey(day.key)}`);
      kvTable([
        ['Nutzung', s.used ? U.fmtHM(s.usageS) : '–'],
        ['AHI', s.ahi != null ? `${f(s.ahi)} /h` : '–'],
        ['Apnoen (A) / Hypopnoen (H)', s.detail ? `${s.counts.A || 0} / ${s.counts.H || 0}` : '–'],
        ['Sessions', s.detail ? String(s.sessions) : t('nur Tageswerte')],
        ['IPAP Median / 95 %', `${f(s.ipap?.median)} / ${f(s.ipap?.p95)} cmH2O`],
        ['EPAP Median / 95 %', `${f(s.epap?.median)} / ${f(s.epap?.p95)} cmH2O`],
        ['Leckage Median / 95 %', `${f(s.leak?.median)} / ${f(s.leak?.p95)} l/min`],
        ['Spontan getriggert', s.spontTrigger != null ? `${f(s.spontTrigger, 0)} %` : '–'],
      ]);
    }

    // ---- Charts
    if (images?.length) {
      h2(`${t('Diagramme')} (${viewTitle})`);
      for (const img of images) {
        const ih = CW * img.h / img.w;
        ensure(ih + 9);
        doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); text(img.title, ML, y);
        let lx = ML + doc.getTextWidth(T(img.title)) + 6;   // Breite im Titel-Font messen
        doc.setFont('helvetica', 'normal'); doc.setFontSize(8);
        for (const l of img.legend || []) {
          doc.setFillColor(...hexToRgb(l.color)); doc.rect(lx, y - 2.2, 4, 1.6, 'F');
          const ln = t(l.name) + (l.dash ? ` (${t('gestrichelt')})` : '');
          text(ln, lx + 5, y);
          lx += 7 + doc.getTextWidth(T(ln));
        }
        doc.setFontSize(9.5);
        y += 1.5;
        doc.addImage(img.dataUrl, 'PNG', ML, y, CW, ih, undefined, 'FAST');
        y += ih + 5;
      }
    }

    // ---- Tageswerte
    h2(t('Tageswerte'));
    const cols = [[t('Tag'), 28], [t('Nutzung'), 22], ['AHI', 14], ['A', 10], ['H', 10], ['IPAP 95%', 20], ['EPAP 95%', 20], [t('Leck 95%'), 20], ['MV', 16], [t('Detail'), 14]];
    const header = () => {
      doc.setFillColor(235, 237, 240); doc.rect(ML, y - 4.2, CW, 6, 'F');
      doc.setFont('helvetica', 'bold'); let x = ML + 1.5;
      for (const [c, w] of cols) { text(c, x, y); x += w; }
      doc.setFont('helvetica', 'normal'); y += 6;
    };
    header();
    doc.setFontSize(8.5);
    for (const d of days.slice().reverse()) {
      if (y + 5 > BOTTOM) { doc.addPage(); y = TOP; doc.setFontSize(9.5); header(); doc.setFontSize(8.5); }
      const s = d.stats;
      const vals = [`${U.fmtWeekday(d.key)} ${U.fmtDayKey(d.key)}`, s.used ? U.fmtHM(s.usageS) : '–', f(s.ahi), s.detail ? String(s.counts.A || 0) : '', s.detail ? String(s.counts.H || 0) : '',
        f(s.ipap?.p95), f(s.epap?.p95), f(s.leak?.p95), f(s.mv?.median), s.detail ? t('ja') : ''];
      let x = ML + 1.5;
      vals.forEach((v, i) => { text(v, x, y); x += cols[i][1]; });
      doc.setDrawColor(230); doc.line(ML, y + 1.3, W - MR, y + 1.3);
      y += 5;
    }
    doc.setFontSize(9.5);

    // ---- Einstellungen
    const p = M.settings.programs[0];
    if (p) {
      h2(`${t('Aktive Einstellungen')}: ${p.name} (${t(p.mode)})`);
      const rows = p.items.filter(i => i.label && !['unknown', 'serial', 'text'].includes(i.kind) && (includeHealth || i.kind !== 'health'))
        .map(i => [i.label, `${i.kind === 'setting' ? t(i.value) : i.value}${i.unit ? ' ' + i.unit : ''}`]);
      kvTable(rows);
    }
    h2(t('Hinweise'));
    const notes = [
      t('Apnoen sind im Export nicht nach obstruktiv/zentral klassifiziert (Typ „A“).'),
      t('SpO₂/Puls: kein Oximeter angeschlossen – keine Werte erfasst.'),
      M.selfTest?.days ? t('AHI-Selbsttest: {ok} von {n} Tagen stimmen mit der Geräteberechnung überein.', { ok: M.selfTest.ok, n: M.selfTest.days }) : null,
      ...M.settings.clockChanges.map(c => t('Geräteuhr am {t} um {d} s umgestellt.', { t: U.fmtDateTime(c.t), d: c.deltaS })),
      t('Dieser Bericht wurde lokal im Browser erzeugt. Er ersetzt keine ärztliche Beurteilung.'),
      t('Haftungsausschluss: Erstellt mit nicht validierter, KI-gestützt entwickelter Software (Vibecoding), bisher nur mit Daten eines ResMed Stellar 150 getestet. Kein Medizinprodukt. Keine Gewähr, keine Haftung.'),
      t('Gesundheitsdaten: Dieser Bericht enthält besonders schützenswerte Gesundheitsdaten (Art. 9 DSGVO). Nur an berechtigte Personen weitergeben.'),
    ].filter(Boolean);
    for (const n of notes) { const wrapped = doc.splitTextToSize(T('– ' + n), CW); ensure(wrapped.length * 4.5); doc.text(wrapped, ML, y); y += wrapped.length * 4.5; }

    // ---- Fußzeilen
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
      doc.setPage(i); doc.setFontSize(8); doc.setTextColor(120);
      const sig = `${A.name} ${A.version} · `;
      text(sig, ML, H - 8);
      doc.textWithLink(T(A.repo.replace(/^https:\/\//, '')), ML + doc.getTextWidth(T(sig)), H - 8, { url: A.repo });
      text(`${period} · ${t('Seite {i} von {n}', { i, n: pages })}`, W - MR, H - 8, { align: 'right' });
    }
    return doc;
  }

  RM.exporters.pdf = { generate };
})(typeof globalThis !== 'undefined' ? globalThis : window);
