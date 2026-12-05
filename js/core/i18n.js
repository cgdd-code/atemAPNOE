/* SPDX-License-Identifier: Unlicense
 * Zweisprachigkeit DE/EN.
 *
 * Konvention: Der deutsche Text ist der Schlüssel. js/i18n/en.js ordnet jedem deutschen Text die
 * englische Übersetzung zu (RM.i18nDicts.en). Fehlt eine Übersetzung, erscheint der deutsche Text
 * (mit ?i18n-debug in der URL zusätzlich eine Konsolenwarnung). Platzhalter: {name}; mit Format
 * {name:dt} (Datum+Uhrzeit), {name:date}, {name:time}.
 *
 * Meldungen, die erst später angezeigt werden (Parser-Warnungen), werden als RM.i18n.msg(key, params)
 * gespeichert und bei der Anzeige mit t(msg) übersetzt.
 */
(function (g) {
  'use strict';
  const RM = (g.RM = g.RM || {});
  const dicts = (RM.i18nDicts = RM.i18nDicts || {});
  let lang = 'de';
  const missing = new Set();

  function fmtParam(v, spec) {
    const U = RM.util;
    if (!spec || !U) return v;
    if (spec === 'dt') return U.fmtDateTime(v);
    if (spec === 'date') return U.fmtDate(v);
    if (spec === 'time') return U.fmtTime(v);
    return v;
  }
  function format(s, p) {
    if (!p) return s;
    return s.replace(/\{(\w+)(?::(\w+))?\}/g, (m, k, spec) => (p[k] == null ? m : String(fmtParam(p[k], spec))));
  }

  // bereits übersetzte Texte (Werte des Wörterbuchs) gelten nicht als fehlend – t() ist damit idempotent
  const valueSets = {};
  function translatedValues(l) { return (valueSets[l] ||= new Set(Object.values(dicts[l] || {}))); }

  function t(s, p) {
    if (s == null) return '';
    if (typeof s === 'object' && s.key) return t(s.key, s.params);
    if (typeof s !== 'string') return String(s);
    let out = s;
    if (lang !== 'de') {
      const d = dicts[lang];
      if (d && Object.prototype.hasOwnProperty.call(d, s)) out = d[s];
      else if (!missing.has(s) && !translatedValues(lang).has(s) && /[A-Za-zÄÖÜäöüß]{2}/.test(s)) {
        missing.add(s);
        if (RM.i18n.debug) console.warn(`[i18n] fehlende Übersetzung (${lang}): ${s}`);
      }
    }
    return format(out, p);
  }

  /** verzögert übersetzbare Meldung; String-Kontext ergibt die deutsche Fassung */
  function msg(key, params) {
    return { key, params, toString() { return format(key, params); } };
  }

  /** statisches HTML übersetzen: data-i18n (Textinhalt) und data-i18n-attr="aria-label,title" */
  function apply(root) {
    if (!root || !root.querySelectorAll) return;
    for (const el of root.querySelectorAll('[data-i18n]')) {
      if (el.dataset.i18nSrc == null) el.dataset.i18nSrc = el.dataset.i18n || el.textContent.trim();
      el.textContent = t(el.dataset.i18nSrc);
    }
    for (const el of root.querySelectorAll('[data-i18n-attr]')) {
      for (const a of el.dataset.i18nAttr.split(',')) {
        const k = `i18nOrig${a.replace(/(^|-)(\w)/g, (m, d, c) => c.toUpperCase())}`;
        if (el.dataset[k] == null) el.dataset[k] = el.getAttribute(a) || '';
        el.setAttribute(a, t(el.dataset[k]));
      }
    }
  }

  RM.i18n = {
    t, msg, format, apply, missing, debug: false,
    get lang() { return lang; },
    languages: ['de', 'en'],
    setLang(l) {
      lang = l === 'en' ? 'en' : 'de';
      if (g.document) g.document.documentElement.lang = lang;
    },
    locale() { return lang === 'en' ? 'en-GB' : 'de-DE'; },
    /** Startsprache: gespeicherte Präferenz, sonst Browsersprache */
    detect(pref) {
      if (pref === 'de' || pref === 'en') return pref;
      const nav = (g.navigator && (g.navigator.languages?.[0] || g.navigator.language)) || 'de';
      return /^de\b/i.test(nav) ? 'de' : 'en';
    },
  };
  try { if (g.location && /[?&]i18n-debug\b/.test(g.location.search)) RM.i18n.debug = true; } catch { /* kein location */ }
})(typeof globalThis !== 'undefined' ? globalThis : window);
