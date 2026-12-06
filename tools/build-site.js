#!/usr/bin/env node
/* SPDX-License-Identifier: Unlicense
 * Baut die GitHub-Pages-Seite nach _site/ (oder in den als Argument übergebenen Ordner):
 *   _site/            Landingpage aus site/ (Platzhalter __VERSION__ → Version aus package.json)
 *   _site/img/        Screenshots aus docs/screenshots/ (de, en)
 *   _site/app/        die App selbst – nur die Whitelist unten, niemals Rohdaten-Ordner
 *   node tools/build-site.js [ziel]     (oder: npm run site)
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, '_site'));
const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

// Dieselbe Auswahl wie build.files der Desktop-App – keine resmed/, tests/, tools/, demo-data*/, docs/ (außer Screenshots)
const APP_FILES = ['index.html', 'css', 'js', 'vendor', 'help', 'docs/screenshots', 'icons', 'LICENSE', 'THIRD_PARTY_LICENSES.md'];

function copy(src, dst) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.cpSync(src, dst, { recursive: true, filter: s => path.basename(s) !== '.DS_Store' });
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

for (const f of fs.readdirSync(path.join(ROOT, 'site'))) copy(path.join(ROOT, 'site', f), path.join(OUT, f));
copy(path.join(ROOT, 'docs/screenshots'), path.join(OUT, 'img'));
copy(path.join(ROOT, 'icons/icon.svg'), path.join(OUT, 'icon.svg'));
for (const f of APP_FILES) copy(path.join(ROOT, f), path.join(OUT, 'app', f));
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');

const idx = path.join(OUT, 'index.html');
fs.writeFileSync(idx, fs.readFileSync(idx, 'utf8').replace(/__VERSION__/g, version));
console.log(`Seite gebaut: ${path.relative(process.cwd(), OUT) || '.'} (Version ${version})`);
