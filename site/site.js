/* SPDX-License-Identifier: Unlicense
 * Landingpage: Sprachumschaltung DE/EN. Kein Netzwerk.
 * Reihenfolge der Startsprache: ?lang= → localStorage → Browsersprache.
 */
(function () {
  'use strict';
  const KEY = 'atemapnoe-site-lang';
  const LANGS = ['de', 'en'];

  function initial() {
    const q = new URLSearchParams(location.search).get('lang');
    if (LANGS.includes(q)) return q;
    try { const s = localStorage.getItem(KEY); if (LANGS.includes(s)) return s; } catch (e) { /* Speicher gesperrt */ }
    return /^de\b/i.test(navigator.language || '') ? 'de' : 'en';
  }

  function apply(lang) {
    document.documentElement.lang = lang;
    document.title = lang === 'de'
      ? 'atemAPNOE – Beatmungsdaten verstehen, privat und offline'
      : 'atemAPNOE – understand your ventilation data, private and offline';
    for (const img of document.querySelectorAll('img[data-src-' + lang + ']')) {
      img.src = img.getAttribute('data-src-' + lang);
      const alt = img.getAttribute('data-alt-' + lang);
      if (alt) img.alt = alt;
    }
    for (const b of document.querySelectorAll('[data-set-lang]')) b.setAttribute('aria-pressed', String(b.dataset.setLang === lang));
  }

  function set(lang) {
    apply(lang);
    try { localStorage.setItem(KEY, lang); } catch (e) { /* Speicher gesperrt */ }
  }

  apply(initial());
  for (const b of document.querySelectorAll('[data-set-lang]')) b.addEventListener('click', () => set(b.dataset.setLang));
})();
