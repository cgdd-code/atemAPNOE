/* SPDX-License-Identifier: Unlicense
 * Stundenfenster für den Detail-Tagesbericht (js/exporters/pdf-hourly.js): eine Berichtsseite
 * je ganzer Stunde, die eine Session schneidet. Reine Logik ohne DOM – in Node testbar.
 */
(function (g) {
  'use strict';
  const RM = (g.RM = g.RM || {});
  RM.analytics = RM.analytics || {};

  /** Sessions (start/end in ms, Gerätezeit) → sortierte volle-Stunden-Fenster [{a, b}] in s.
   *  Eine Session 22:10–23:05 ergibt zwei Fenster: 22:00–23:00 und 23:00–24:00.
   *  Zwei Sessions in derselben Stunde ergeben ein gemeinsames Fenster. */
  function hourWindows(sessions) {
    const hours = new Set();
    for (const s of sessions || []) {
      if (!(s.end > s.start)) continue;
      const first = Math.floor(s.start / 3600000);
      const last = Math.floor((s.end - 1) / 3600000);
      for (let h = first; h <= last; h++) hours.add(h);
    }
    return [...hours].sort((x, y) => x - y).map(h => ({ a: h * 3600, b: (h + 1) * 3600 }));
  }

  RM.analytics.hours = { hourWindows };
})(typeof globalThis !== 'undefined' ? globalThis : window);
