/* SPDX-License-Identifier: Unlicense
 * EDF+-Annotationen (TAL = Time-stamped Annotation List).
 * Jeder TAL eines Records wird verarbeitet und die Dauer nach \x15 immer ausgewertet
 * (Apnoen haben 10–18 s). Die Onsets sind Sekunden relativ zum Dateistart.
 * Zeitmarken-TALs ohne Text (z. B. "+0\x14\x14") werden übersprungen.
 */
(function (g) {
  'use strict';
  const RM = g.RM;
  const U = RM.util;

  const TAL_RE = /^([+-]\d+(?:\.\d*)?)(?:\x15(\d+(?:\.\d*)?)?)?\x14([\s\S]*)$/;

  function parseAnnotations(buf, hdr) {
    const u8 = new Uint8Array(buf);
    const sigIdx = hdr.signals.findIndex(s => s.label === 'EDF Annotations');
    if (sigIdx < 0) throw new RM.parser.edf.EdfError('{name}: kein "EDF Annotations"-Signal', { name: hdr.name });
    const s = hdr.signals[sigIdx];
    const events = [];
    let malformed = 0;
    for (let r = 0; r < hdr.nrec; r++) {
      const start = hdr.hdrsize + r * hdr.recBytes + s.sampleOffset * 2;
      const end = start + s.nr * 2;
      let p = start;
      while (p < end) {
        if (u8[p] === 0) { p++; continue; }       // Padding zwischen/nach TALs
        let q = p;
        while (q < end && u8[q] !== 0) q++;
        const tal = U.latin1(u8, p, q - p);
        p = q + 1;
        const m = TAL_RE.exec(tal);
        if (!m) { malformed++; continue; }
        const texts = m[3].split('\x14').filter(x => x.length);
        if (!texts.length) continue;               // reine Zeitmarke des Records
        const onset = parseFloat(m[1]);
        const duration = m[2] != null && m[2] !== '' ? parseFloat(m[2]) : 0;
        for (const text of texts) events.push({ onset, duration, text, record: r });
      }
    }
    return { events, malformed };
  }

  /** "Key:alt:neu" bzw. "Key:Wert" aufteilen (SCH-Notation, Richtung alt → neu) */
  function splitKeyValues(text) {
    const parts = text.split(':');
    return { key: parts[0], values: parts.slice(1) };
  }

  RM.parser.edfplus = { parseAnnotations, splitKeyValues };
})(typeof globalThis !== 'undefined' ? globalThis : window);
