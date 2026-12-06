/* SPDX-License-Identifier: Unlicense
 * Lädt die Browser-Skripte (klassische Skripte, keine Module) per vm in Node – ohne DOM.
 * Gemeinsam genutzt von tests/run-tests.js (Demodaten) und lokalen Tests mit echten Daten.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const APP_SCRIPTS = [
  'js/core/version.js', 'js/core/i18n.js', 'js/i18n/en.js', 'js/core/util.js', 'js/core/bus.js',
  'js/parser/edf.js', 'js/parser/edfplus.js', 'js/parser/tgt.js', 'js/parser/errorlog.js', 'js/parser/resmed.js',
  'js/analytics/stats.js', 'js/analytics/downsample.js', 'js/analytics/hours.js',
  'js/exporters/oscar-csv.js', 'js/exporters/stats-export.js',
  'js/archive/hash.js', 'js/archive/compare.js', 'js/archive/store-mem.js', 'js/archive/store-idb.js', 'js/archive/archive.js', 'js/archive/backup.js',
];

function loadApp() {
  const ctx = { console, setTimeout, clearTimeout, TextDecoder, TextEncoder, Blob: globalThis.Blob, URL, crypto: globalThis.crypto,
    CompressionStream: globalThis.CompressionStream, DecompressionStream: globalThis.DecompressionStream, Response: globalThis.Response };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const f of APP_SCRIPTS) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  return ctx.RM;
}

/** File-Ersatz für Node (size, slice, arrayBuffer) */
function nodeFile(buf, name) {
  return {
    name, size: buf.length,
    slice: (a = 0, b = buf.length) => nodeFile(buf.subarray(a, b), name),
    arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length),
  };
}
/** Ordner rekursiv als [{ path, file }] (wie webkitRelativePath) */
function walk(dir, base = path.basename(dir)) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p, `${base}/${e.name}`));
    else out.push({ path: `${base}/${e.name}`, file: nodeFile(fs.readFileSync(p), e.name) });
  }
  return out;
}

function checker() {
  const c = { pass: 0, fail: 0 };
  c.check = (name, ok, info = '') => {
    if (ok) c.pass++; else c.fail++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info !== '' ? `  [${info}]` : ''}`);
  };
  c.done = () => { console.log(`\n${c.pass} bestanden, ${c.fail} fehlgeschlagen`); process.exit(c.fail ? 1 : 0); };
  return c;
}

module.exports = { ROOT, APP_SCRIPTS, loadApp, nodeFile, walk, checker };
