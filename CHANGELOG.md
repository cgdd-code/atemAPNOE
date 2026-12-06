# Changelog

All notable changes to atemAPNOE are documented here.
Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) · Versioning: [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- **Website on GitHub Pages** (`site/`, German/English): explains the features with screenshots, links the desktop downloads, points out the honest limitations and summarises the Stellar 150 format documentation. Built by `tools/build-site.js` (`npm run site`) and deployed by `.github/workflows/pages.yml`.
- **The app runs directly from the website** under `/app/` – still fully local, no network access.

### Changed
- **Wording: exported device data instead of "SD card".** The Stellar 150 exports its data to a USB stick, other ResMed devices write to an SD card. The interface (button now **Select export folder** / **Exportordner auswählen**), archive notes, user guides, READMEs, website and format documentation now speak of the exported device data and the export medium (USB stick or SD card). The format reference is titled "data export format reference"; its file name stays the same.

## [0.3.0] – 2026-12-06

### Added
- **Detailed day report (PDF)**: new export for the selected night – one A4 page per hour of use, each page showing all channels stacked (events, flow, mask pressure with IPAP/EPAP, leak, tidal volume, minute/alveolar ventilation, respiratory rate, Ti/Te, snoring; SpO₂/pulse when present), with a shared hourly x-axis, night-wide y-scales and no tables. Channels without data keep their row; rendering progress is shown and the surface stays responsive.
- **App icon** for the macOS and Windows builds (`icons/icon.png`, rendered from `icons/icon.svg` via `npm run`-less `tools/make-icon.js`, Playwright) – flow and pressure waves in the app's colours on navy, rounded corners.
- **Optional desktop app (Electron shell)**: the unchanged app packaged for Windows and macOS – `npm run desktop` to try it from source, `npm run dist:mac` for a universal `.dmg`. The shell serves the app via a custom `atemapnoe://` protocol (no `file://`), sandboxed renderer, no Node in the page, no updater, no network. Windows installers are built by a GitHub Actions workflow (manual run or `v*` tags). READMEs and both user guides explain why the apps are unsigned and how to start them despite the system warning.
- Desktop archive notice: inside the packaged app, the archive hint no longer claims storage is shared with Chrome.
- `AGENTS.md` with guidelines for AI coding agents (privacy rules, layout, conventions, checklist).
- `docs/RESMED_STELLAR150_FORMAT_REFERENCE.md`: standalone, anonymised reference of the Stellar 150 SD card format (consolidated from the initial analysis and the audit, including errata and open questions).

### Changed
- Desktop artifacts are named after the app version (`atemAPNOE-macos-<version>` / `atemAPNOE-windows-<version>`, read from `package.json`), and pushing a `v*` tag now publishes both builds to GitHub Releases; manual workflow runs still upload artifacts only.

## [0.2.0] – 2026-12-05

### Added
- **Device archive** (opt-in): imported data is kept permanently in the browser (IndexedDB), one archive per device (serial number, product, model). Raw files are stored unmodified, deduplicated by SHA-256 and gzip-compressed where useful.
- **Incremental import with check report**: every new export is compared day by day and session by session with the archive (new / identical / completed / more complete in archive / conflict). Overlap confirms continuity; gaps, new devices, reset cards and new clock changes are reported. Contradicting serial numbers or damaged core files block the import. Conflicts are decided per entry, both versions are kept and the decision can be changed later.
- Choices before saving: *Save to archive*, *View only (do not save)*, *Cancel*; already archived exports are recognised.
- Archive view: all imports merged like one complete card; data table section *Archive / imports* (import history, conflicts and decisions) and a *Source* column for days and sessions.
- **Backup file** `.atemapnoe` per device (ZIP with original files and manifest) and restore, also into an existing archive or on another computer, with SHA-256 verification.
- Device list on the start page and in the *Archive* dialog: period, days with usage, detailed nights, imports, storage, last import, backup reminder; rename and delete (confirmed by typing the device name).
- Parser merges several exports of the same device (STR per day, SCH/SEV/AEV deduplicated, error log united) and checks serial numbers across all files.
- Synthetic partial exports `demo-data-parts/` and archive tests (`tests/archive-tests.js`, part of `npm test`).
- User guide chapter “Device archive and incremental import” (DE/EN), new screenshots; archive format documented in `docs/FORMAT.md`.

### Changed
- Renamed from astralAPNOE to **atemAPNOE** (program, repository, download file names; display preferences are migrated automatically).
- Synthetic `.crc` files of the demo data are now deterministic.

## [0.1.0] – 2026-12-05

First public version (private repository).

### Added
- Offline web app (`index.html`, opens via double-click from `file://`, no server, no network access).
- Import of complete ResMed SD card folders (button and drag & drop, including subfolders) or single files.
- Parsers for EDF/EDF+ (STR, SCH, SEV, AEV, DATALOG BRF/BRP/EVE/BBB/SAD), `.tgt` settings with CRC32 check, error log.
- Daily view: synchronised charts (events, flow, mask pressure with IPAP/EPAP, leak, tidal volume, minute/alveolar ventilation, respiratory rate, Ti/Te), event overlay, zoom (wheel, drag, 1 min/5 min/1 h/whole night), panning, crosshair tooltip, navigator.
- Long-term statistics with KPI cards and trends (usage, AHI/AI, pressure, leak, ventilation, tidal volume, respiratory rate).
- Data table view (days, sessions, events, breaths, settings, settings history, device events, error log, data check incl. integrity, PII locations and AHI self-test).
- Exports: OSCAR-compatible CSV (Summary/Sessions/Details), statistics as JSON/CSV/Markdown, PDF report (jsPDF) and print layout. Every export names program, version and repository.
- German/English user interface (switchable, remembered), German and English user guide (`help/`).
- Light/dark theme, keyboard operation, screen-reader labels.
- Privacy defaults: serial number masked, diagnosis and body height hidden; exports exclude them unless explicitly requested.
- Synthetic demo data generator (`tools/make-demo-data.js`) and bundled `demo-data/`.
- Tests against the demo data (`npm test`).

### Known limitations
- Developed with AI assistance (vibecoding) and so far tested only with data from a single ResMed Stellar 150.
- Apnoeas are not classified as obstructive/central in Stellar exports.
