/* SPDX-License-Identifier: Unlicense
 * Electron-Hauptprozess der Desktop-Fassung von atemAPNOE.
 *
 * Die App selbst bleibt unverändert (klassische Skripte, kein Node im Renderer:
 * sandbox + contextIsolation). Geladen wird über das eigene Schema atemapnoe://,
 * nicht über file:// – file:// hätte in Electron höhere Rechte und würde XSS
 * den Zugriff auf beliebige lokale Dateien erlauben. Der Protocol-Handler
 * jailt alle Zugriffe auf den App-Paket-Ordner; localStorage/IndexedDB liegen
 * damit in einem eigenen, dauerhaften App-Profil statt im mit anderen
 * file://-Seiten geteilten Chrome-Speicher.
 *
 * Netzwerk: keins. net.fetch liest ausschließlich lokale file://-URLs für den
 * Protocol-Handler; kein Updater, kein Crash-Reporting. Externe Links (nur der
 * Repository-Link, siehe tests/run-tests.js) öffnen nach Klick im Systembrowser.
 *
 * Start: npm run desktop · Rauchtest: ATEMAPNOE_SMOKE=1 npx electron .
 */
'use strict';
const { app, BrowserWindow, protocol, net, shell } = require('electron');
const path = require('node:path');
const url = require('node:url');

const SCHEME = 'atemapnoe';
const ROOT = path.resolve(__dirname, '..');   // App-Paket-Wurzel (electron/ liegt direkt darunter)
const SMOKE = process.env.ATEMAPNOE_SMOKE === '1' || process.argv.includes('--smoke');

// standard+secure: damit localStorage/IndexedDB wie auf einer echten Herkunft funktionieren
protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true } }]);

/** Pfad (URL-dekodiert) innerhalb des App-Pakets auflösen; null, wenn er ausbricht */
function safeResolve(pathname) {
  const abs = path.resolve(ROOT, '.' + decodeURIComponent(pathname));
  return abs === ROOT || abs.startsWith(ROOT + path.sep) ? abs : null;
}

/** atemapnoe://-Anfrage → lokale Datei aus dem App-Paket */
function serveApp(request) {
  const abs = safeResolve(new URL(request.url).pathname);
  if (!abs) return new Response('Pfad außerhalb des App-Pakets', { status: 403 });
  return net.fetch(url.pathToFileURL(abs).toString());
}

/** Renderer absichern: Navigation/Neufenster nur innerhalb atemapnoe://, Externes → Systembrowser */
function harden(win) {
  win.webContents.on('will-navigate', (e, u) => { if (!u.startsWith(SCHEME + ':')) e.preventDefault(); });
  win.webContents.setWindowOpenHandler(({ url: u }) => {
    if (u.startsWith(SCHEME + ':')) openWindow(u);            // Hilfe-Seiten: zweites Fenster gleicher Herkunft
    else if (/^https?:$/.test(new URL(u).protocol)) shell.openExternal(u);  // nur Repo-Link (von tests/run-tests.js geprüft)
    return { action: 'deny' };
  });
  win.webContents.on('did-fail-load', (e, code, desc, u, isMain) => {
    console.error(`Laden fehlgeschlagen: ${u} – ${code} ${desc}`);
    if (SMOKE && isMain) app.exit(1);
  });
  if (SMOKE) win.webContents.once('did-finish-load', () => { console.log('SMOKE OK'); app.exit(0); });
}

function openWindow(target) {
  const win = new BrowserWindow({
    width: 1280, height: 800, title: 'atemAPNOE', show: false, backgroundColor: '#ffffff',
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true },
  });
  win.once('ready-to-show', () => win.show());
  harden(win);
  win.loadURL(target);
  return win;
}

app.whenReady().then(() => {
  protocol.handle(SCHEME, serveApp);
  openWindow(`${SCHEME}://./index.html`);
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) openWindow(`${SCHEME}://./index.html`); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
