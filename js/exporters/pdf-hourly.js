/* SPDX-License-Identifier: Unlicense
 * Detail-Tagesbericht: PDF mit einer A4-Seite je ganzer Stunde der gewählten Nacht
 * (Stundenfenster aus js/analytics/hours.js). Jede Seite zeigt alle Kanäle untereinander –
 * Ereignisse, Atemfluss, Maskendruck, Leckage, Atemzugvolumen, Minuten-/alveoläre Ventilation,
 * Atemfrequenz, Ti/Te, Schnarchen; SpO₂/Puls kommen dazu, wenn die Nacht sie hat – mit
 * gemeinsamer Stunden-X-Achse. Keine Tabellen: die gehören in den normalen PDF-Bericht.
 *
 * Die Charts entstehen offscreen über RM.charts.ChartGroup (die Chart-Definitionen teilt die
 * Tagesansicht über RM.views.dayChartHelpers), sodass Y-Achsskalen und Farben identisch sind.
 * Vor dem Zeichnen wird je Stunde auf die Chartbreite dezimiert (RM.analytics.downsample.minmax
 * in getData), damit auch lange Nächte flüssig bleiben; zwischen den Stunden gibt die Oberfläche
 * kurz ab (onProgress).
 */
(function (g) {
  'use strict';
  const RM = g.RM;
  const U = RM.util;
  const t = (s, p) => RM.i18n.t(s, p);

  const T = s => String(s ?? '').replace(/₂/g, '2').replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/[•·]/g, '·')
    .replace(/→/g, '->').replace(/✓/g, 'ok').replace(/⚠/g, '!').replace(/[^\x00-\xFF–—„“”‚‘’…€]/g, '?');
  const hexToRgb = h => { const m = /^#?([0-9a-f]{6})$/i.exec(h || ''); if (!m) return [120, 120, 120]; const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const nextFrame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));

  /** feste Reihenfolge der neun Kanäle; SpO₂/Puls nur, wenn die Nacht sie enthält */
  const FIXED = ['events', 'flow', 'pressure', 'leak', 'tv', 'mv', 'rr', 'tite', 'snore'];
  const OXI = ['spo2', 'pulse'];

  async function generate({ model: M, day, includeSerial = false, onProgress = null }) {
    const { jsPDF } = g.jspdf;
    const A = RM.APP;
    const sessions = day.sessions;
    const wins = RM.analytics.hours.hourWindows(sessions);
    if (!wins.length) throw new Error('keine Stundenfenster');

    // Wellenformen laden (wie Tagesansicht) und Tagesdaten/Chart-Definitionen aufbauen
    const waves = await Promise.all(sessions.map(s => RM.parser.resmed.loadWaveforms(s)));
    const data = RM.views.dayChartHelpers.buildDayData(sessions, waves);
    const st = { hiddenEvents: [] };
    const ids = [...FIXED, ...OXI.filter(id => RM.channelAvailability(RM.channels.find(c => c.id === id), sessions).ok)];
    const rows = ids.map(id => {
      const ch = RM.channels.find(c => c.id === id);
      const def = RM.views.dayChartHelpers.makeDef(ch, data, st);
      return { ch, def };
    });

    // offscreen Chart-Gruppe; X-Grenzen = erste bis letzte Berichts-Stunde
    const host = U.el('div', { class: 'charts', style: 'position:fixed;left:-20000px;top:0;width:1224px;' });
    document.body.append(host);
    const group = new RM.charts.ChartGroup({ key: 'pdf-hourly', host, tooltip: U.el('div'), onRange: () => {} });
    group.setFull(wins[0].a, wins[wins.length - 1].b);
    group.events = data.events;
    group.hiddenEvents = new Set();
    group.overlay = false;                                   // Ereignisse nur in der Ereignis-Zeile
    try {
      for (const r of rows) if (r.def) r.chart = group.add(r.def);

      // Zeilenmaße: Labelzeile + Bild; proportional stauchen, wenn die Seite nicht reicht
      const W = 210, H = 297, ML = 12, MR = 12, CW = W - ML - MR, TOP = 25, BOTTOM = 281;
      const labelH = 5, gap = 2.6, emptyH = 8;
      const chartW = group.charts[0]?.u.width || 1200;
      const imgMm = rows.map(r => (r.def ? CW * (r.def.height || 120) / chartW : 0));
      const fixed = rows.reduce((s, r, i) => s + labelH + gap + (r.def ? 0 : emptyH), 0);
      const imgTotal = imgMm.reduce((a, b) => a + b, 0);
      const scale = imgTotal > BOTTOM - TOP - fixed ? (BOTTOM - TOP - fixed) / imgTotal : 1;

      const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
      doc.setProperties({ title: T(`${t('Detail-Tagesbericht')} – ${A.name}`), subject: T(t('Auswertung Heimbeatmung')), creator: T(A.signature()), author: '', keywords: A.repo });
      const serial = includeSerial ? M.device.serial : U.maskSerial(M.device.serial, '*');
      const dev = `${(M.device.product || '–').replace(/_/g, ' ')} (${M.device.model || '–'}) · ${t('Seriennummer')}: ${serial}`;

      for (let wi = 0; wi < wins.length; wi++) {
        const { a, b } = wins[wi];
        group.setRange(a, b);
        await nextFrame();                                   // Charts je Stunde neu zeichnen
        if (wi) doc.addPage();
        let y = TOP;
        doc.setFont('helvetica', 'bold'); doc.setFontSize(12.5);
        doc.text(T(`${t('Detail-Tagesbericht')} – ${A.name}`), ML, y); y += 5.4;
        doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(80);
        doc.text(T(`${t('Nacht')} ${U.fmtWeekday(day.key)} ${U.fmtDayKey(day.key)} · ${t('Gerät')}: ${dev}`), ML, y); y += 4.2;
        doc.text(T(`${t('Stunde')} ${U.fmtTime(a * 1000)} – ${U.fmtTime(b * 1000)} · ${t('Zeitangaben in Gerätezeit (Zeitzone unbekannt)')}`), ML, y); y += 5;
        doc.setTextColor(0);

        const imgs = group.images();
        let k = 0;
        for (let ri = 0; ri < rows.length; ri++) {
          const r = rows[ri];
          const img = r.def ? imgs[k++] : null;
          doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5);
          doc.text(T(t(r.ch.label)), ML, y);
          let lx = ML + doc.getTextWidth(T(t(r.ch.label))) + 4;
          doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5);
          if (img) {
            for (const l of img.legend) {
              doc.setFillColor(...hexToRgb(l.color)); doc.rect(lx, y - 2, 3.4, 1.6, 'F');
              const ln = t(l.name) + (l.dash ? ` (${t('gestrichelt')})` : '');
              doc.text(T(ln), lx + 4.4, y);
              lx += 6.6 + doc.getTextWidth(T(ln));
            }
          } else {
            doc.setTextColor(130); doc.text(T(t('keine Daten')), lx, y); doc.setTextColor(0);
          }
          y += 1.4;
          if (img) {
            const ih = imgMm[ri] * scale;
            doc.addImage(img.dataUrl, 'PNG', ML, y, CW, ih, undefined, 'FAST');
            y += ih + gap;
          } else {
            doc.setDrawColor(225); doc.line(ML, y + 3.2, W - MR, y + 3.2);
            y += emptyH;
          }
        }
        onProgress?.(wi + 1, wins.length);
        await new Promise(r => setTimeout(r, 0));           // Oberfläche atmen lassen
      }

      // Fußzeilen: Hinweis, Signatur mit Repository-Link, Seitenzahl
      const pages = doc.getNumberOfPages();
      for (let i = 1; i <= pages; i++) {
        doc.setPage(i); doc.setFontSize(7.5); doc.setTextColor(120);
        doc.text(T(t('Nicht validierte Software (Vibecoding), kein Medizinprodukt. Enthält Gesundheitsdaten – nur an berechtigte Personen weitergeben.')), ML, H - 11.5);
        doc.setFontSize(8);
        const sig = `${A.name} ${A.version} · `;
        doc.text(T(sig), ML, H - 7.5);
        doc.textWithLink(T(A.repo.replace(/^https:\/\//, '')), ML + doc.getTextWidth(T(sig)), H - 7.5, { url: A.repo });
        doc.text(T(t('Seite {i} von {n}', { i, n: pages })), W - MR, H - 7.5, { align: 'right' });
      }
      return doc;
    } finally {
      group.destroy();
      host.remove();
    }
  }

  RM.exporters.pdfHourly = { generate };
})(typeof globalThis !== 'undefined' ? globalThis : window);
