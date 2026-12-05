#!/usr/bin/env node
/* SPDX-License-Identifier: Unlicense
 * Erzeugt die Screenshots für README und Benutzeranleitung aus dem laufenden Programm –
 * ausschließlich mit den synthetischen Demodaten (demo-data/).
 *   npm install            (einmalig, installiert Playwright als devDependency)
 *   npx playwright install chromium
 *   npm run screenshots    → docs/screenshots/{de,en}/*.png
 * Auf macOS wird zusätzlich Seite 1 des PDF-Berichts per Quick Look (qlmanage) als PNG gerendert.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const APP = 'file://' + path.join(ROOT, 'index.html');
const DATA = path.join(ROOT, 'demo-data');
const PARTS = path.join(ROOT, 'demo-data-parts');
const OUT = path.join(ROOT, 'docs', 'screenshots');

const L = {
  de: { daily: 'Tagesansicht', overview: 'Langzeit-Statistik', table: 'Daten-Tabelle', check: 'Datenprüfung', settings: 'Einstellungen', events: 'Ereignisse', whole: 'Ganze Nacht', all: 'Alle', keepAll: 'Alle: Archiv behalten', imports: 'Archiv / Importe' },
  en: { daily: 'Daily view', overview: 'Long-term statistics', table: 'Data table', check: 'Data check', settings: 'Settings', events: 'Events', whole: 'Whole night', all: 'All', keepAll: 'All: keep archive', imports: 'Archive / imports' },
};

(async () => {
  const browser = await chromium.launch();
  for (const lang of ['de', 'en']) {
    const dir = path.join(OUT, lang);
    fs.mkdirSync(dir, { recursive: true });
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, colorScheme: 'light', locale: lang === 'de' ? 'de-DE' : 'en-GB', acceptDownloads: true });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const shot = async (name, opts = {}) => { await page.waitForTimeout(350); await page.screenshot({ path: path.join(dir, `${name}.png`), ...opts }); console.log(`  ${lang}/${name}.png`); };
    const t = L[lang];

    await page.goto(APP);
    await page.locator(`[data-lang="${lang}"]`).click();
    await shot('01-start');

    await page.setInputFiles('#in-folder', DATA);
    await page.waitForSelector('.charts .chart-card', { timeout: 30000 });
    // Nacht mit zwei Sessions (zweite Detailnacht) zeigen
    const exp = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'demo-expected.json'), 'utf8'));
    await page.locator(`#cal-${exp.detailDays[2]}`).click();
    await page.waitForSelector('.charts .chart-card');
    await page.locator('#progress').evaluate(el => { el.hidden = true; });
    await shot('02-daily');

    await page.getByRole('button', { name: lang === 'de' ? 'Zeitfenster 5 Minuten' : 'Time window 5 minutes' }).click();
    await page.waitForTimeout(300);
    const box = await page.locator('.charts .chart-card').nth(1).locator('.u-over').boundingBox();
    await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.4);
    await shot('03-zoom-tooltip');
    await page.mouse.move(5, 5);

    await page.getByRole('button', { name: t.whole }).click();
    await page.locator('#btn-theme').click();
    await page.waitForTimeout(500);
    await shot('04-dark');
    await page.locator('#btn-theme').click();
    await page.waitForTimeout(300);

    const strDay = new Date(Date.parse(exp.detailDays[0]) - 7 * 864e5).toISOString().slice(0, 10);   // genutzter Tag ohne Detaildaten
    await page.locator(`#cal-${strDay}`).click();
    await page.waitForTimeout(300);
    await shot('05-daily-values-only');

    await page.getByRole('tab', { name: t.overview }).click();
    await page.getByRole('button', { name: t.all, exact: true }).click();
    await shot('06-overview');
    await shot('06-overview-full', { fullPage: true });

    await page.getByRole('tab', { name: t.table }).click();
    await shot('07-table-days');
    await page.getByRole('tab', { name: t.check, exact: true }).click();
    await shot('08-data-check');
    await page.getByRole('tab', { name: t.settings, exact: true }).click();
    await shot('09-settings');

    await page.getByRole('tab', { name: t.daily }).click();
    await page.locator(`#cal-${exp.detailDays[3]}`).click().catch(() => {});
    await page.waitForSelector('.charts .chart-card');
    await page.locator('#btn-export').click();
    await shot('10-export-menu');
    await page.locator('[data-export="pdf"]').click();
    await shot('11-export-dialog');
    const dl = page.waitForEvent('download');
    await page.locator('#export-ok').click();
    const pdf = path.join(os.tmpdir(), `atemapnoe-${lang}.pdf`);
    await (await dl).saveAs(pdf);
    if (process.platform === 'darwin') {
      try {
        execFileSync('qlmanage', ['-t', '-s', '1400', '-o', os.tmpdir(), pdf], { stdio: 'ignore' });
        fs.copyFileSync(`${pdf}.png`, path.join(dir, '12-pdf-report.png'));
        console.log(`  ${lang}/12-pdf-report.png`);
      } catch { console.log('  (PDF-Vorschau übersprungen)'); }
    }

    await page.locator('#btn-about').click();
    await shot('13-about');
    await page.keyboard.press('Escape');

    // Geräte-Archiv: älteren Teil-Export A anlegen, demo-data ergänzt ihn, D-tampered zeigt einen Widerspruch
    await page.goto(APP);
    await page.locator(`[data-lang="${lang}"]`).click();
    await page.locator('#btn-archive-enable').click();
    const openDialog = async d => { await page.setInputFiles('#in-folder', d); await page.waitForSelector('#archive-dialog[open]', { timeout: 60000 }); };
    const commit = async n => { await page.locator('#archive-commit').click(); await page.waitForFunction(k => RM.state.get().model?.archive?.imports.length === k, n, { timeout: 60000 }); };
    await openDialog(path.join(PARTS, 'A-older'));
    await page.locator('#archive-dialog fieldset input[type=checkbox]').check();
    await commit(1);
    await openDialog(DATA);
    await shot('15-archive-preview');
    await commit(2);
    await openDialog(path.join(PARTS, 'D-tampered'));
    await page.getByRole('button', { name: t.keepAll }).click();
    await shot('16-archive-conflict');
    await commit(3);
    await page.locator('#progress').evaluate(el => { el.hidden = true; });
    await page.getByRole('tab', { name: t.table }).click();
    await page.getByRole('tab', { name: t.imports, exact: true }).click();
    await shot('17-archive-imports');
    await page.reload();
    await page.waitForSelector('#archive-home .machine-card');
    await page.locator('#archive-home').scrollIntoViewIfNeeded();
    await shot('14-archive-home');

    if (errors.length) { console.error(`Seitenfehler (${lang}):`, errors); process.exitCode = 1; }
    await ctx.close();
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
