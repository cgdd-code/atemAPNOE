/* SPDX-License-Identifier: Unlicense
 * Theme und Sprache vor dem ersten Zeichnen setzen (kein Aufblitzen). Externe Datei statt Inline-Skript wegen CSP. */
(function () {
  var p = {};
  try { p = JSON.parse(localStorage.getItem('atemapnoe-prefs-v1') || localStorage.getItem('astral' + 'apnoe-prefs-v1') || localStorage.getItem('rm-auswertung-prefs-v1') || '{}'); } catch (e) { /* kein Storage */ }
  document.documentElement.setAttribute('data-theme', p.theme || (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  var nav = (navigator.languages && navigator.languages[0]) || navigator.language || 'de';
  document.documentElement.lang = p.lang === 'de' || p.lang === 'en' ? p.lang : (/^de\b/i.test(nav) ? 'de' : 'en');
})();
