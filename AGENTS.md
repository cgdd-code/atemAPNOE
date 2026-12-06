# AGENTS.md

Guidance for AI coding agents (Claude Code, Codex, Copilot …) working on **atemAPNOE**: an offline browser app that reads exported ResMed device data (USB stick or SD card; EDF/EDF+, `.tgt`) and shows daily charts, long-term statistics, tables and exports, with an optional per-device archive in IndexedDB.

User-facing documentation is in `README.md` / `README.de.md`, `help/{de,en}.html` and `docs/FORMAT.md`. This file covers how to work on the code.

**Before touching a parser, read [docs/RESMED_STELLAR150_FORMAT_REFERENCE.md](docs/RESMED_STELLAR150_FORMAT_REFERENCE.md).** It is the verified, anonymised reference for every file of a device data export, including the pitfalls (errata) found during the audit. New format findings go there, with how they were verified and never with real values.

## Hard rules

1. **Health data and privacy come first.**
   - Never commit, paste, log or upload real therapy data. Real data lives only in folders ignored by git: `resmed/`, `docs/01–05_*.md`, `docs/audit/` and `tests/local/`. Do not move, copy or quote anything from there into tracked files.
   - Tracked files must not contain the following. Fixtures and screenshots use only the synthetic data in `demo-data/` and `demo-data-parts/`.
     - real serial numbers
     - diagnosis or body height
     - real therapy values or dates
     - absolute home paths, personal names or e-mail addresses
   - Keep the defaults:
     - Serial number masked, diagnosis and body height hidden.
     - These fields are excluded from exports unless the user opts in.
     - Persistent archiving is **opt-in**.
2. **No network.** The app must work from `file://` with no server. Do not add:
   - CDNs, web fonts, analytics or `fetch`/XHR/WebSocket/beacon calls
   - remote URLs in `index.html`

   The CSP (`connect-src 'none'`) and `tests/run-tests.js` enforce this: `npm test` scans all app code (`js/` + `index.html`) for `http(s)` URLs and fails on any that does not start with the repo URL – URLs in code comments count too.
3. **No build step, no modules.** Plain classic scripts (IIFE), loaded in order by `index.html`, sharing the namespace `globalThis.RM`.
   - Do not introduce ES modules, bundlers, TypeScript or frameworks.
   - Third-party code goes vendored into `vendor/` and is listed in `THIRD_PARTY_LICENSES.md`.
4. **Every UI string is translatable.**
   - Write German text in the code via `t('Deutscher Text', { param })`; the German text is the key.
   - Add the English translation to `js/i18n/en.js`.
   - `npm test` fails on missing keys. `index.html?i18n-debug` logs any that are still missing at runtime.
   - The test collects keys by regex over single-quoted `t('…')`/`msg('…')`/`M('…')` calls, `data-i18n` attributes in `index.html`, `label:`/`caption:` arrays in `js/views/{archive,table}.js` and `block/note/new Error/confirm()` calls in `js/archive/`. Text shown any other way is not checked – extend the scanner in `tests/run-tests.js` when you introduce a new pattern.
5. **Do not make medical claims.** The app is not a medical device, and the notices (vibecoding, tested only with a Stellar 150, disclaimer) must stay in place.

## Layout

```
index.html            entry point: CSP, dialogs, script order (dependencies first)
css/main.css          all styles (light/dark via CSS variables)
js/core/              version.js (name, version, repo), i18n, util (U.el, formatting, download), bus/state, theme
js/i18n/en.js         English dictionary
js/parser/            edf, edfplus, tgt (CRC32), errorlog, resmed.js (export data model, multi-export merge, PARSER_VERSION)
js/analytics/         statistics, downsampling, hour windows (pure logic for the hourly PDF)
js/archive/           hash (SHA-256, gzip), compare (fingerprint, fold, compare, resolve – pure logic),
                      store-idb / store-mem (same interface), archive (analyze/commit/open), backup (.atemapnoe ZIP)
js/views/             registry, daily, overview, table, sidebar, charts, archive (device list, preview dialog, import history)
js/exporters/         OSCAR CSV, JSON/CSV/Markdown, PDF (jsPDF), PDF hourly report (one page per hour)
js/app.js             wiring: import flow, archive flow, menus, state → UI
electron/             Electron desktop shell (see "Desktop shell"): atemapnoe:// protocol, sandboxed window
help/                 user guides de/en (screenshots from docs/screenshots/)
site/                 GitHub Pages landing page (de/en in one file, data-l="de|en"); built by tools/build-site.js
                      together with the app under /app/, deployed by .github/workflows/pages.yml
demo-data/            synthetic device export (generated); demo-data-parts/: synthetic partial exports for archive tests
tools/                make-demo-data.js, screenshots.js, make-icon.js (Playwright), check-version.js
tests/                run-tests.js, archive-tests.js, load-app.js (loads app scripts into a Node vm)
```

## Commands

Node.js 18 or newer is needed for the tooling only; the app itself needs none.

```sh
npm test                 # demo-data tests + archive tests (Node only, no browser)
npm run demo             # regenerate demo-data/, demo-data-parts/, tests/demo-expected.json
npm run screenshots      # needs: npm install && npx playwright install chromium; writes docs/screenshots/{de,en}/*.png
npm run check-version    # package.json, js/core/version.js and CHANGELOG.md must agree
npm run desktop          # Electron app from source (needs npm install)
npm run dist:mac         # universal macOS .dmg → out/ (electron-builder, --publish never)
npm run site             # build the GitHub Pages site → _site/ (landing page + app under /app/)
```

`npm test` loads the app scripts into a DOM-less Node `vm` (`tests/load-app.js`) – only the files listed in `APP_SCRIPTS` are covered, not `js/views/**` or `js/app.js`. It also fails when `package.json`, `js/core/version.js` and the current version heading in `CHANGELOG.md` disagree.

`tests/local/*.js` run against real data where it exists locally (ignored by git). Run them if you touch the parser or the archive, but never commit them or their output.

## Conventions

- **Code style:** `'use strict'`, two-space indent, single quotes, small functions. Keep the file's SPDX header (`Unlicense`). Code comments are in German; keep that style in existing files.
- **DOM:** build elements with `RM.util.el(tag, attrs, ...children)`, which uses no `innerHTML` for data. Never put file contents into HTML unescaped.
- **New views:** register them via `js/views/registry.js` and add the script tag to `index.html`. New scripts that tests need must also go into `APP_SCRIPTS` in `tests/load-app.js`.
- **Parser changes:**
  - Keep parsing tolerant: report problems as warnings in the model, don't throw. Store them as `RM.i18n.msg('Deutscher Text', params)` so they are translated when displayed.
  - Bump `PARSER_VERSION` in `js/parser/resmed.js` when the output changes.
  - Add or extend tests with synthetic data. If new fields are needed, extend `tools/make-demo-data.js` and re-run `npm run demo` – it rewrites the expected values in `tests/demo-expected.json`, so review that diff.
- **Archive changes:**
  - Comparison and merge rules live in `js/archive/compare.js`. Keep that file free of DOM and storage code so it stays testable in Node.
  - Both stores must keep the same interface.
  - Changes to stored records or the backup `manifest.json` must stay readable for existing archives and backups; document them in `docs/FORMAT.md`.
- **Accessibility:** controls must be keyboard-reachable and carry labels/ARIA. Charts need a table equivalent.
- **Exports:** every export names the program, version and repository (`RM.APP`).

## Desktop shell (Electron)

`electron/` is a thin shell; the browser app stays the source of truth and keeps working from `file://`.

- Renderer rules apply there too: no Node in the page (`sandbox`, `contextIsolation`, `nodeIntegration: false`), and the app is served via the custom `atemapnoe://` protocol, never `file://` (which has higher privileges in Electron).
- `electron/main.js` must stay free of network calls: `net.fetch` there only serves local `file://` URLs for the protocol handler. No updater, no crash reporting.
- Packaging uses the `build.files` whitelist in `package.json`. Never widen it to `resmed/`, `tests/`, `tools/`, `demo-data*/`, `docs/` (except `docs/screenshots/`) or a bare `**/*` – the packer reads the working tree, not git, so real data would end up in the app. `npm test` fails on such patterns.
- The app icon comes from `icons/icon.svg`, rendered by `tools/make-icon.js` into `icons/icon.png` and wired via `build.mac.icon` / `build.win.icon`; edit the SVG, never the PNG.
- Windows is built on GitHub Actions (`.github/workflows/desktop.yml`, manual run or `v*` tag): manual runs upload artifacts only; tag builds publish both installers to the GitHub Release of that tag (the Windows job runs after the macOS job so both land in the same release). The workflow needs a committed `package-lock.json` for `npm ci`.
- Artifacts carry the version in their name: the workflow reads it from `package.json` (`atemAPNOE-{macos,windows}-<version>`), so the names stay correct at releases without manual upkeep.
- Smoke-test the shell without UI interaction: `ATEMAPNOE_SMOKE=1 npx electron .` opens the window, waits for the page load and exits 0 (exit 1 on `did-fail-load`).
- `electron/main.js` runs in the Electron main process, not in the browser renderer: never add it to `APP_SCRIPTS` in `tests/load-app.js`.
- READMEs and user guides explain how to start the unsigned apps (Gatekeeper/SmartScreen) and point users to the GitHub *Releases* for downloads.

## Before finishing a change

1. `npm test` passes, with no missing translations.
2. Optional: if you changed the UI, open `index.html?i18n-debug` with `demo-data/` (and `demo-data-parts/` for the archive) in a browser and check the console. For non-trivial renderer changes (charts, exports, dialogs), a short Playwright/Chromium run against `demo-data/` – import, click through, download – catches what the Node tests cannot see (they run without DOM).
3. User-visible changes are recorded in `CHANGELOG.md` under `[Unreleased]`.
4. **The four user documents always describe the current state of the project:** `README.md`, `README.de.md`, `help/en.html`, `help/de.html`. Features, exports, limitations, download and start instructions must match the code in the same change – never leave them describing the previous state. (Example: since the first published tag, users download the desktop apps from GitHub *Releases*, not from workflow artifacts.) Update screenshots when the UI changes. The landing page `site/index.html` counts as a fifth user document: keep its feature list, download links and format summary in step, in both languages.
5. Releases:
   - bump `js/core/version.js`, `package.json`, the CHANGELOG, the help-page footers and the version lines in both READMEs
   - run `npm run check-version`
   - tag `vX.Y.Z`
6. Privacy check before every commit:
   - `git diff --cached` contains no real data, no personal paths and nothing from the ignored folders.
   - The repository is **public** – every push is world-readable immediately; the privacy rules above are the hard limit, and `resmed/`, `docs/audit/`, `docs/0*.md` and `tests/local/` stay ignored forever.

## Commits

- Commit or push only when asked.
- Use the repository's configured git identity. Do not set a personal name or e-mail.
- Write short imperative subjects, and explain *why* in the body when it is not obvious.
