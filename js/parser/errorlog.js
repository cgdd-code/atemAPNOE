/* SPDX-License-Identifier: Unlicense
 * ERRORLOG/errorLog.txt: Ringpuffer mit festen 100-B-Zeilen (98 Zeichen + CRLF), mit Leerzeichen aufgefüllt.
 * Kopfzeile "NNNNN END (…)" (vermutlich die Schreibposition). Die Reihenfolge ist NICHT zeitlich
 * sortiert, weil die Uhr umgestellt wurde.
 */
(function (g) {
  'use strict';
  const RM = g.RM;
  const LINE_RE = /^(\d{4})-(\d\d)-(\d\d)_(\d\d)-(\d\d)-(\d\d)\s+(\S+)\s+(\S+)\s+(.*)$/;

  function parse(text) {
    const entries = [];
    const unparsed = [];
    let header = null;
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trimEnd();
      if (!line.trim()) continue;
      const h = /^(\d+)\s+END\b/.exec(line);
      if (h && header == null) { header = { writePos: +h[1], text: line }; continue; }
      const m = LINE_RE.exec(line);
      if (!m) { unparsed.push(line); continue; }
      entries.push({
        t: Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]),
        level: m[7], module: m[8], message: m[9].trim(), position: entries.length,
      });
    }
    return { header, entries, unparsed };
  }

  RM.parser.errorlog = { parse };
})(typeof globalThis !== 'undefined' ? globalThis : window);
