/* SPDX-License-Identifier: Unlicense
 * Kern-Hilfsfunktionen. Klassisches Skript (kein ES-Modul), damit index.html per file:// läuft.
 *
 * ZEITMODELL: Die Geräteuhr speichert lokale Wanduhrzeit OHNE Zeitzone.
 * Intern wird jede Gerätezeit als "Wanduhr-Millisekunden" via Date.UTC(...) dargestellt und
 * IMMER mit UTC-Methoden formatiert. So verschiebt weder die Zeitzone noch die Sommerzeit
 * des Browsers die angezeigten Uhrzeiten.
 */
(function (g) {
  'use strict';
  const RM = (g.RM = g.RM || {});
  RM.parser = RM.parser || {};
  RM.analytics = RM.analytics || {};
  RM.views = RM.views || {};
  RM.exporters = RM.exporters || {};

  const pad = (n, w = 2) => String(n).padStart(w, '0');
  const DAY_MS = 86400000;
  const HOUR_MS = 3600000;

  const U = {
    DAY_MS, HOUR_MS, pad,

    wall(y, mo, d, h = 0, mi = 0, s = 0) { return Date.UTC(y, mo - 1, d, h, mi, s); },

    /** 'YYYY-MM-DD' der Wanduhr */
    dayKey(ms) { const d = new Date(ms); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; },
    /** Nutzungstag: Fenster 12:00 → 12:00 (Start vor 12:00 gehört zum Vortag) */
    utilDay(ms) { return U.dayKey(ms - 12 * HOUR_MS); },
    dayKeyToMs(key) { const [y, m, d] = key.split('-').map(Number); return Date.UTC(y, m - 1, d); },
    addDays(key, n) { return U.dayKey(U.dayKeyToMs(key) + n * DAY_MS); },

    /** Sprache der Oberfläche (RM.i18n), Standard Deutsch */
    _en() { return RM.i18n && RM.i18n.lang === 'en'; },
    /** DE: 30.06.2025 · EN: 2025-06-30 (ISO, eindeutig für alle englischsprachigen Leser) */
    fmtDate(ms) { const d = new Date(ms); return U._en() ? `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` : `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`; },
    /** kurze Achsenbeschriftung: DE 23.03. · EN 23 Mar */
    fmtDayShort(ms) { const d = new Date(ms); return U._en() ? `${d.getUTCDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]}` : `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}.`; },
    /** aktuelle lokale Zeit (Exportzeitpunkt): EN ISO-artig, DE dd.mm.yyyy, hh:mm */
    fmtNow() { const d = new Date(), p = n => String(n).padStart(2, '0'); const hm = `${p(d.getHours())}:${p(d.getMinutes())}`;
      return U._en() ? `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${hm}` : `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}, ${hm}`; },
    fmtMonth(ms) { return new Date(ms).toLocaleDateString(U._en() ? 'en-GB' : 'de-DE', { month: 'long', year: 'numeric', timeZone: 'UTC' }); },
    fmtDayKey(key) { return U.fmtDate(U.dayKeyToMs(key)); },
    fmtWeekday(key) { return (U._en() ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] : ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'])[new Date(U.dayKeyToMs(key)).getUTCDay()]; },
    /** Wochentags-Kürzel ab Montag (Kalenderkopf) */
    weekdaysMon() { return U._en() ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] : ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']; },
    fmtTime(ms, withSec = true) { const d = new Date(ms); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}` + (withSec ? `:${pad(d.getUTCSeconds())}` : ''); },
    fmtDateTime(ms) { return `${U.fmtDate(ms)} ${U.fmtTime(ms)}`; },
    /** ISO-8601 ohne Zone ('YYYY-MM-DDTHH:MM:SS') – bewusst ohne 'Z', da Zeitzone unbekannt */
    isoLocal(ms) { if (ms == null || !isFinite(ms)) return ''; return new Date(ms).toISOString().slice(0, 19); },
    /** Sekunden → 'H:MM:SS' */
    fmtDuration(sec) {
      if (sec == null || !isFinite(sec)) return '–';
      sec = Math.round(sec);
      return `${Math.floor(sec / 3600)}:${pad(Math.floor(sec % 3600 / 60))}:${pad(sec % 60)}`;
    },
    /** Sekunden → '7 h 12 min' */
    fmtHM(sec) {
      if (sec == null || !isFinite(sec)) return '–';
      const m = Math.round(sec / 60);
      return `${Math.floor(m / 60)} h ${pad(m % 60)} min`;
    },
    fmtNum(v, dec = 1) {
      if (v == null || !isFinite(v)) return '–';
      return v.toLocaleString(U._en() ? 'en-GB' : 'de-DE', { minimumFractionDigits: dec, maximumFractionDigits: dec });
    },
    /** maschinenlesbar (Punkt als Dezimaltrenner) */
    num(v, dec = 2) { return v == null || !isFinite(v) ? '' : String(Math.round(v * 10 ** dec) / 10 ** dec); },

    /** Lineares Perzentil über ein bereits sortiertes Array (p in 0..1) */
    percentileSorted(s, p) {
      if (!s.length) return null;
      const i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
      return s[lo] + (s[hi] - s[lo]) * (i - lo);
    },
    /** Perzentile einer (ggf. typisierten) Reihe, NaN/null werden ignoriert */
    quantiles(arr, ps) {
      const s = [];
      for (let i = 0; i < arr.length; i++) { const v = arr[i]; if (v != null && !Number.isNaN(v)) s.push(v); }
      s.sort((a, b) => a - b);
      const out = {};
      for (const p of ps) out[p] = U.percentileSorted(s, p);
      out.n = s.length;
      out.max = s.length ? s[s.length - 1] : null;
      out.min = s.length ? s[0] : null;
      return out;
    },
    median(arr) { return U.quantiles(arr, [0.5])[0.5]; },
    sum(arr) { let t = 0; for (const v of arr) t += v || 0; return t; },

    /** Seriennummer maskieren: nur die letzten 5 Ziffern zeigen */
    maskSerial(s, ch = '•') { if (!s) return '–'; return ch.repeat(Math.max(0, s.length - 5)) + s.slice(-5); },

    escapeHtml(s) {
      return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },
    csvCell(v) {
      if (v == null) return '';
      const s = String(v);
      return /[",;\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    },
    toCsv(header, rows) {
      return [header, ...rows].map(r => r.map(U.csvCell).join(',')).join('\r\n') + '\r\n';
    },

    latin1(u8, off = 0, len = u8.length - off) {
      let s = '';
      const end = Math.min(u8.length, off + len);
      for (let i = off; i < end; i++) s += String.fromCharCode(u8[i]);
      return s;
    },

    nextTick() { return new Promise(r => setTimeout(r, 0)); },

    /** Download über Blob-URL (keine Netzwerkzugriffe) */
    download(name, content, mime = 'text/plain;charset=utf-8') {
      const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = name; a.style.display = 'none';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    },

    el(tag, attrs = {}, ...children) {
      const e = document.createElement(tag);
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') e.className = v;
        else if (k === 'text') e.textContent = v;
        else if (k === 'html') e.innerHTML = v;
        else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
        else e.setAttribute(k, v === true ? '' : v);
      }
      for (const c of children.flat()) if (c != null) e.append(c.nodeType ? c : document.createTextNode(c));
      return e;
    },

    cssVar(name) {
      return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    },
  };

  RM.util = U;
})(typeof globalThis !== 'undefined' ? globalThis : window);
