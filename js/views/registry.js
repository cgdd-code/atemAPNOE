/* SPDX-License-Identifier: Unlicense
 * View-Registry und Kanal-/Ereignis-Registry.
 *
 * Eine neue Ansicht einbinden (z. B. "Flusskurven-Detailanalyse"):
 *   1. Datei js/views/meine-ansicht.js anlegen:
 *        RM.views.register({ id: 'flowdetail', title: 'Flussanalyse', order: 40,
 *          mount(host, ctx) { … },        // DOM aufbauen; ctx = { state, model, bus }
 *          update(ctx, patch) { … },      // auf Zustandsänderungen reagieren
 *          unmount() { … },               // Charts/Listener aufräumen
 *          getChartImages: async () => [] // optional: Bilder für den PDF-Export
 *        });
 *   2. <script src="js/views/meine-ansicht.js"></script> in index.html vor js/app.js ergänzen.
 * Der Tab erscheint dann automatisch.
 */
(function (g) {
  'use strict';
  const RM = g.RM;

  const list = [];
  RM.views.register = def => {
    if (list.some(v => v.id === def.id)) throw new Error(`View "${def.id}" ist bereits registriert`);
    list.push(def);
    list.sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
  };
  RM.views.all = () => list.slice();
  RM.views.get = id => list.find(v => v.id === id);

  /* ---------------------------------------------------------------- Kanäle der Tagesansicht
   * kind: 'events' | 'wave' (Wellenform, 25 Hz) | 'breath' (pro Atemzug) | 'oxi' (1 Hz)
   * Ein Kanal kann Wellenform UND Atemzugwerte kombinieren (Druck + IPAP/EPAP).
   * color: CSS-Variable (Referenzpalette); die Farbe folgt der Größe, nicht der Reihenfolge.
   */
  RM.channels = [
    { id: 'events', label: 'Ereignisse', kind: 'events', height: 96, desc: 'Ereignis-Spur (Apnoen, Hypopnoen …)' },
    { id: 'flow', label: 'Atemfluss', unit: 'l/min', kind: 'wave', height: 170,
      wave: [{ label: 'Flow', name: 'Fluss', color: '--s1', width: 1 }] },
    { id: 'pressure', label: 'Maskendruck', unit: 'cmH₂O', kind: 'wave', height: 150,
      wave: [{ label: 'Pressure', name: 'Druck', color: '--s1', width: 1 }],
      breath: [{ col: 'IPAP', name: 'IPAP', color: '--s2', width: 2 }, { col: 'EPAP', name: 'EPAP', color: '--s3', width: 2 }] },
    { id: 'leak', label: 'Leckage', unit: 'l/min', kind: 'breath', height: 110,
      breath: [{ col: 'Leak', name: 'Leck', color: '--s1', width: 1.5 }] },
    { id: 'tv', label: 'Atemzugvolumen', unit: 'ml', kind: 'breath', height: 110,
      breath: [{ col: 'TiVol', name: 'Vt', color: '--s1', width: 1.5 }] },
    { id: 'mv', label: 'Minuten- und alveoläre Ventilation', unit: 'l/min', kind: 'breath', height: 110,
      breath: [{ col: 'MinVol', name: 'Minutenvolumen', color: '--s1', width: 1.5 }, { col: 'AMV', name: 'Alv. Ventilation', color: '--s2', width: 1.5 }] },
    { id: 'rr', label: 'Atemfrequenz', unit: '/min', kind: 'breath', height: 110,
      breath: [{ col: 'RR', name: 'AF', color: '--s1', width: 1.5 }] },
    { id: 'tite', label: 'Inspirations-/Exspirationszeit', unit: 's', kind: 'breath', height: 110,
      breath: [{ col: 'Ti', name: 'Ti', color: '--s1', width: 1.5 }, { col: 'TE', name: 'Te', color: '--s2', width: 1.5 }] },
    { id: 'snore', label: 'Schnarchen', unit: '', kind: 'wave', height: 90, wave: [{ label: 'Snore', name: 'Schnarchen', color: '--s1', width: 1 }] },
    { id: 'spo2', label: 'SpO₂', unit: '%', kind: 'oxi', height: 100, oxi: { key: 'spo2', name: 'SpO₂', color: '--s1' } },
    { id: 'pulse', label: 'Puls', unit: '/min', kind: 'oxi', height: 100, oxi: { key: 'pulse', name: 'Puls', color: '--s1' } },
  ];

  /** Ist ein Kanal in den Sessions des Tages vorhanden? → { ok, note } */
  RM.channelAvailability = (ch, sessions) => {
    if (!sessions.length) return { ok: false, note: 'keine Detaildaten' };
    if (ch.kind === 'events') return { ok: true };
    if (ch.kind === 'oxi') {
      return sessions.some(s => s.oximetry[ch.oxi.key]) ? { ok: true } : { ok: false, note: 'kein Oximeter angeschlossen' };
    }
    const hasWave = ch.wave && sessions.some(s => Object.values(s.waveformInfo).flat().some(w => ch.wave.some(c => c.label === w.label)));
    const hasBreath = ch.breath && sessions.some(s => s.breaths && ch.breath.some(b => s.breaths.cols[b.col]));
    return hasWave || hasBreath ? { ok: true } : { ok: false, note: 'im Export nicht enthalten' };
  };

  /* ---------------------------------------------------------------- Ereignistypen (OSCAR-Kürzel) */
  RM.eventTypes = [
    { code: 'OA', label: 'Obstruktive Apnoe', color: '--s5' },
    { code: 'CA', label: 'Zentrale Apnoe', color: '--s6' },
    { code: 'A', label: 'Apnoe (nicht klassifiziert)', color: '--s2' },
    { code: 'H', label: 'Hypopnoe', color: '--s7' },
    { code: 'RE', label: 'RERA', color: '--s4' },
    { code: 'FL', label: 'Flusslimitierung', color: '--s3' },
    { code: 'PB', label: 'Periodische Atmung', color: '--s1' },
  ];
  RM.eventType = code => RM.eventTypes.find(t => t.code === code) || { code, label: code.replace(/^X:/, ''), color: '--s8' };
})(typeof globalThis !== 'undefined' ? globalThis : window);
