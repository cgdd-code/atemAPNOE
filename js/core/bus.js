/* SPDX-License-Identifier: Unlicense
 * Event-Bus und zentraler Zustand.
 * Ansichten melden sich per RM.bus.on('state', fn) an und reagieren auf Änderungen.
 * UI-Präferenzen (Theme, Toggles) bleiben in localStorage. Messdaten werden dort nie abgelegt.
 */
(function (g) {
  'use strict';
  const RM = (g.RM = g.RM || {});

  const handlers = new Map();
  RM.bus = {
    on(evt, fn) { if (!handlers.has(evt)) handlers.set(evt, new Set()); handlers.get(evt).add(fn); return () => handlers.get(evt).delete(fn); },
    emit(evt, payload) {
      for (const fn of handlers.get(evt) || []) {
        try { fn(payload); } catch (e) { console.error(`Fehler im Handler für "${evt}":`, e); }
      }
    },
  };

  const PREF_KEY = 'atemapnoe-prefs-v1';
  const OLD_PREF_KEYS = ['astral' + 'apnoe-prefs-v1', 'rm-auswertung-prefs-v1'];   // Vorversionen, werden einmalig übernommen
  const PERSIST = ['lang', 'theme', 'hiddenChannels', 'hiddenEvents', 'sidebarCollapsed', 'overviewRange', 'eventOverlay'];

  function loadPrefs() {
    try {
      const ls = g.localStorage;
      if (ls && !ls.getItem(PREF_KEY)) {
        const old = OLD_PREF_KEYS.find(k => ls.getItem(k));
        if (old) ls.setItem(PREF_KEY, ls.getItem(old));
      }
      for (const k of OLD_PREF_KEYS) ls?.removeItem(k);
      return JSON.parse(ls?.getItem(PREF_KEY) || '{}');
    } catch { return {}; }
  }
  function savePrefs(st) {
    try {
      const o = {};
      for (const k of PERSIST) o[k] = st[k];
      g.localStorage?.setItem(PREF_KEY, JSON.stringify(o));
    } catch { /* z. B. Safari privat / file:// ohne Storage – ignorieren */ }
  }

  const prefs = loadPrefs();
  const state = {
    model: null,              // Ergebnis von RM.parser.resmed.load()
    view: 'daily',            // aktiver Tab (id aus der View-Registry)
    selectedDay: null,        // 'YYYY-MM-DD' (Nutzungstag)
    excludedSessions: [],     // Session-IDs, die in der Tagesansicht ausgeblendet sind
    lang: RM.i18n ? RM.i18n.detect(prefs.lang) : 'de',
    theme: prefs.theme || null,
    hiddenChannels: prefs.hiddenChannels || ['tite'],
    hiddenEvents: prefs.hiddenEvents || [],
    sidebarCollapsed: !!prefs.sidebarCollapsed,
    overviewRange: prefs.overviewRange || 30,
    eventOverlay: prefs.eventOverlay !== false,
    showPII: false,           // Seriennummer / Diagnose sichtbar? (nie persistiert)
  };

  if (RM.i18n) RM.i18n.setLang(state.lang);

  RM.state = {
    get: () => state,
    set(patch, { silent = false } = {}) {
      Object.assign(state, patch);
      if ('lang' in patch && RM.i18n) RM.i18n.setLang(state.lang);
      savePrefs(state);
      if (!silent) RM.bus.emit('state', { state, patch });
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
