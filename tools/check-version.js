#!/usr/bin/env node
/* SPDX-License-Identifier: Unlicense
 * Prüft, dass package.json, js/core/version.js und CHANGELOG.md dieselbe Version nennen (vor jedem Release).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const js = /version:\s*'([^']+)'/.exec(fs.readFileSync(path.join(ROOT, 'js/core/version.js'), 'utf8'))[1];
const cl = /^## \[(\d+\.\d+\.\d+[^\]]*)\]/m.exec(fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8'))?.[1];
const docs = ['README.md', 'README.de.md', 'help/de.html', 'help/en.html'].filter(f => !fs.readFileSync(path.join(ROOT, f), 'utf8').includes(js));
if (docs.length) console.log(`Version ${js} fehlt in: ${docs.join(', ')}`);
const ok = pkg === js && js === cl && !docs.length;
console.log(`package.json ${pkg} · version.js ${js} · CHANGELOG ${cl} → ${ok ? 'OK' : 'ABWEICHUNG'}`);
process.exit(ok ? 0 : 1);
