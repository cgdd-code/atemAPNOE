#!/usr/bin/env node
/* SPDX-License-Identifier: Unlicense
 * Rendert icons/icon.svg zu icons/icon.png (1024x1024, mit Alphakanal für die runden Ecken),
 * der Icon-Quelle der Electron-Builds (build.mac.icon / build.win.icon in package.json).
 *   node tools/make-icon.js     (braucht: npm install && npx playwright install chromium)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'icons', 'icon.svg');
const OUT = path.join(ROOT, 'icons', 'icon.png');

(async () => {
  const svg = fs.readFileSync(SRC, 'utf8');
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:transparent}svg{display:block}</style></head><body>${svg}</body></html>`;
  const tmp = path.join(ROOT, 'icons', '.icon-render.html');
  fs.writeFileSync(tmp, html);
  try {
    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1024, height: 1024 }, deviceScaleFactor: 1 });
    await page.goto('file://' + tmp);
    await page.locator('svg').screenshot({ path: OUT, omitBackground: true });
    await browser.close();
  } finally { fs.rmSync(tmp, { force: true }); }
  console.log(`icon.png geschrieben (${OUT.replace(ROOT + path.sep, '')})`);
})().catch(e => { console.error(e.message); process.exit(1); });
