# atemAPNOE

**English** · [Deutsch](README.de.md)

Offline browser app to analyse and visualise the exported data of ResMed ventilators (USB stick or SD card) – daily charts, long-term statistics, data tables and exports (OSCAR CSV, JSON, CSV, Markdown, PDF). One HTML file, opened by double-click: no server, no installation, no account, no network.

**Website: [cgdd-code.github.io/atemAPNOE](https://cgdd-code.github.io/atemAPNOE/)** · **[Open the app in your browser](https://cgdd-code.github.io/atemAPNOE/app/)**

Version **0.3.0** · [Changelog](CHANGELOG.md) · [User guide (EN)](help/en.html) · [Benutzeranleitung (DE)](help/de.html) · License: [The Unlicense](LICENSE)

> [!WARNING]
> **Vibecoded software – please read.**
> atemAPNOE was written largely with an AI coding assistant (Claude Code) and has **not** been formally reviewed, validated or certified.
> So far it has been **tested only with data from a single ResMed Stellar 150**. Other devices (AirSense, AirCurve, Lumis, Astral …), firmware versions or settings may produce wrong or incomplete results – silently.
> It is **not a medical device**. Do not make or change therapy decisions based on it; talk to your doctor or equipment provider.

> [!CAUTION]
> **Health data.** Ventilator data is health data, a special category of personal data (Art. 9 GDPR). atemAPNOE processes it **only locally in your browser** and cannot open network connections. Exports, printouts and screenshots still contain health data – be careful whom you share them with. Serial number, diagnosis and body height are hidden and excluded from exports by default. **Never attach real therapy data to issues.**

![Daily view](docs/screenshots/en/02-daily.png)

## Contents

- [Quick start](#quick-start)
- [Features](#features)
- [Desktop app (Windows and macOS)](#desktop-app-windows-and-macos)
- [Supported data and limitations](#supported-data-and-limitations)
- [Privacy](#privacy)
- [Architecture](#architecture)
- [Development and tests](#development-and-tests)
- [Versioning](#versioning)
- [Disclaimer](#disclaimer)
- [License](#license)

## Quick start

1. Download or clone the repository.
2. Double-click `index.html` (current Chrome, Edge, Firefox or Safari).
3. Export the device data (the Stellar 150 exports to a USB stick, other devices write to an SD card), click **Select export folder** and choose a *copy* of the export folder – or drag the folder into the window.
4. No data at hand? Select the bundled [`demo-data/`](demo-data) folder: 60 days of **synthetic** data with four detailed nights.

The UI language (German/English) is chosen from your browser and can be switched with **DE | EN** in the header. **Help** opens the detailed user guide.

## Features

### Import

Drop the whole export folder (with subfolders) or pick it via the button; single files work too. All files are read locally; a summary of what was found appears in the data check.

![Start page](docs/screenshots/en/01-start.png)

### Device archive (optional)

The device keeps detailed nights only for a limited time. Enable the **device archive** and atemAPNOE keeps every import permanently in this browser (IndexedDB) – one archive per device, identified by serial number, product and model. Each newer export of the device data **extends** the archive:

- Before anything is stored, a **check report** compares every day and session with the archive: *new*, *identical (confirmed)*, *completed* (a day still in progress at the previous export), *more complete in archive* (older export – nothing is overwritten) or *conflict*. At least one identical day or session proves that the export really continues the archive; a gap, a new device or reset device data must be confirmed.
- Contradicting serial numbers or damaged core files **block** the import. Real conflicts are decided per entry (keep archive / use new version); both versions are stored and the decision can be changed later.
- Raw files are stored unmodified and deduplicated by SHA-256 (gzip where it helps). Opening an archive merges all imports like one complete export; the data table shows the import history and the source of every day and session.
- **Backup file** `.atemapnoe` per device (plain ZIP with the original files and a manifest) to survive clearing browser data or to move to another computer; restore merges with the same checks.

![Check report: the export extends the archive](docs/screenshots/en/15-archive-preview.png)

![Device archive on the start page](docs/screenshots/en/14-archive-home.png)

### Daily view

Key figures of the night (usage, AHI, apnoeas/hypopnoeas, IPAP/EPAP, leak, minute ventilation, spontaneous triggering) and synchronised charts: events, flow, mask pressure with IPAP/EPAP, leak, tidal volume, minute/alveolar ventilation, respiratory rate, Ti/Te and – with an oximeter – SpO₂ and pulse. A navigator shows the whole night; the calendar marks used days and days with detailed data.

### Zoom, pan and tooltip

Drag to zoom, mouse wheel to zoom at the pointer, <kbd>Shift</kbd> + drag/wheel to pan, double-click for the whole night, fixed windows (1 min / 5 min / 1 h), keyboard control in the focused chart. The crosshair tooltip lists every channel at that moment; events can be overlaid on all charts.

![Zoomed to 5 minutes with tooltip](docs/screenshots/en/03-zoom-tooltip.png)

### Days with daily values only

For days that exist only in the device's daily summary (`STR.edf`), usage intervals and the device's statistics are shown.

![Day with daily values only](docs/screenshots/en/05-daily-values-only.png)

### Dark theme

Follows the operating system until you switch it; every chart colour has a tuned dark variant.

![Dark theme](docs/screenshots/en/04-dark.png)

### Long-term statistics

Periods of 7/14/30/90 days, all, or a custom range. KPI tiles (days used, days ≥ 4 h, average usage, weighted AHI/AI, pressure and leak percentiles, ventilation) and daily trend charts with reference lines. Click a day to open it.

![Long-term statistics](docs/screenshots/en/06-overview.png)

### Data table and data check

Sortable tables for days, sessions, events, breaths, settings (all programs side by side), settings history, device events and the error log. The **data check** verifies every file's structure and checksum (CRC32 for `.tgt`), lists import notices, cross-checks the device AHI against the individual events (self-test) and shows where personal data occurs.

![Daily values table](docs/screenshots/en/07-table-days.png)
![Data check](docs/screenshots/en/08-data-check.png)
![Settings](docs/screenshots/en/09-settings.png)

### Exports

| Format | Contents |
|---|---|
| OSCAR `Summary.csv` / `Sessions.csv` / `Details.csv` | OSCAR-compatible columns; a trailing comment line names the generator |
| Statistics JSON | everything machine-readable, with a `generator` object (name, version, repository, license) |
| Statistics CSV | one row per day; first line names the generator |
| Markdown report | readable report with header and footer naming the generator |
| PDF report | KPI tables and the visible charts; every page footer links to the repository |
| Detailed day report (PDF) | one A4 page per hour of the selected night, all channels, no tables |
| Print | browser print view with a footer naming the generator |

**Every export names the program, its version and a link to this repository.** The export dialog chooses the period and the privacy options; serial number, diagnosis and body height are excluded unless you tick them.

![Export menu](docs/screenshots/en/10-export-menu.png)
![Export dialog](docs/screenshots/en/11-export-dialog.png)
![PDF report, page 1](docs/screenshots/en/12-pdf-report.png)

### Language, about, help

German and English UI, switchable at any time; exports follow the UI language (OSCAR headers stay English for compatibility). **About** shows version, license, the vibecoding notice, the disclaimer and the health-data notice. **Help** opens the user guide in [English](help/en.html) or [German](help/de.html).

![About dialog](docs/screenshots/en/13-about.png)

## Desktop app (Windows and macOS)

Besides the browser version, the same application exists as a standalone program – no browser, fully offline, identical features. Under the hood it is an Electron shell around the unchanged app.

- **Where to get it:** on GitHub, in the **Releases** section of the repository: pick the latest version and download `atemAPNOE-<version>-universal.dmg` (Intel and Apple Silicon Macs) or `atemAPNOE-Setup-<version>.exe` (Windows). To build it yourself: `npm run dist:mac` (macOS) or via the workflow (Windows); manual workflow runs also leave downloadable artifacts under *Actions*.
- **Why is it unsigned?** On first launch, macOS and Windows check whether a program carries a **digital signature** – a kind of ID for its publisher. Apple and Microsoft issue such IDs only for an annual fee and an identity check (Apple about 99 US dollars per year, Windows certificates are paid, too). This private project buys none. The warning therefore does **not** mean that malware was found – only that the system does not know the publisher. Confirm the launch only if you downloaded the file from your own GitHub page or built it yourself.
- **Starting on macOS:** double-click the app. On macOS 15 (Sequoia) and later: *System Settings* → *Privacy & Security* → scroll down → **“Open Anyway”** → confirm with password or fingerprint. On older macOS versions: right-click (or <kbd>Ctrl</kbd> + click) the app → *Open* → *Open* again in the dialog. Needed only on the very first launch; afterwards the app opens normally.
- **Starting on Windows:** double-click the installer. In the blue “Windows protected your PC” window click **“More info”**, then **“Run anyway”**; the installation proceeds and the program starts.
- **Archive and updates:** in the desktop app the device archive lives in the application's own profile, separate from the browser; move an existing browser archive via the `.atemapnoe` backup file. There is no auto-update: a new version simply replaces the program, archive data stays.
- Step-by-step for beginners: [User guide – desktop app](help/en.html#desktop).

## Supported data and limitations

- Tested with: **ResMed Stellar 150 only** (format `22_STELLAR_150V4`). Other ResMed devices use related formats and may partly work – untested. The Stellar 150 exports its data to a USB stick; other ResMed devices write the same kind of folder to an SD card.
- Reads `STR.edf`, `SCH/SEV/AEV.edf`, `DATALOG/*/{BRF,BRP,EVE,BBB,SAD}.edf`, `Identification.tgt`, `SETTINGS/*.tgt` and `ERRORLOG/`. See [docs/FORMAT.md](docs/FORMAT.md) and the full [format reference](docs/RESMED_STELLAR150_FORMAT_REFERENCE.md) (usable independently of atemAPNOE).
- The Stellar 150 does not classify apnoeas as obstructive/central; they appear as “apnoea (unclassified)”.
- Detailed charts exist only for nights still present in `DATALOG`.
- The device stores no time zone; all times are device wall-clock time. A usage day runs from noon to noon.

## Privacy

- 100 % local: no server, no CDN, no web fonts, no analytics. A Content Security Policy (`connect-src 'none'`) blocks network access; the automated tests check that the code contains no network APIs.
- Without the archive, data stays in memory only and is gone when you close the tab. Only display preferences (language, theme, charts) are kept in `localStorage`.
- The device archive is **opt-in**. It is stored **unencrypted** in the browser profile (IndexedDB) on this computer; Chrome shares that storage between all `file://` pages (in the desktop app the archive lives in the application's own profile instead). Backup files contain all health data and the serial number – keep them safe.
- Serial number, diagnosis and body height are masked in the UI and excluded from exports by default.
- The demo data and all screenshots in this repository are synthetic.

## Architecture

Plain HTML, CSS and JavaScript – no build step, no framework, no modules (so it works from `file://`). Two vendored libraries: [uPlot](https://github.com/leeoniya/uPlot) (charts) and [jsPDF](https://github.com/parallax/jsPDF) (PDF), both MIT.

```
index.html            entry point (CSP, script order)
js/core/              version, i18n, utilities, state bus, theme
js/i18n/en.js         English dictionary (German text is the key)
js/parser/            EDF/EDF+, .tgt, error log, data model of an export
js/analytics/         statistics, downsampling
js/archive/           device archive: hashing, comparison, IndexedDB/memory store, backup (ZIP)
js/views/             daily view, overview, table, sidebar, charts, archive UI
js/exporters/         OSCAR CSV, JSON/CSV/Markdown, PDF
electron/             desktop shell (Electron): atemapnoe:// protocol, sandboxed window
.github/workflows/    desktop builds (universal macOS, Windows setup), artifacts without release
help/                 user guides (de, en)
demo-data/            synthetic sample export
demo-data-parts/      synthetic partial exports for the archive (older, other device, tampered, device data reset)
tools/                demo-data generator, screenshots, version check
tests/                tests against the demo data
```

## Development and tests

Requires Node.js ≥ 18 for the tools (not for using the app).

```sh
npm test                 # parser, statistics, exports, translations, privacy checks, archive merge (demo data)
npm run demo             # regenerate demo-data/ and tests/demo-expected.json
npm install && npx playwright install chromium
npm run screenshots      # regenerate docs/screenshots/{de,en}
npm run check-version    # package.json, js/core/version.js and CHANGELOG agree
npm run desktop          # run the desktop app from source (Electron)
npm run dist:mac         # build the universal macOS program (.dmg) → out/
```

Open `index.html?i18n-debug` to log any UI text that lacks an English translation.

Guidelines for AI coding agents (rules, layout, conventions, checklist): [AGENTS.md](AGENTS.md).

## Versioning

[Semantic Versioning](https://semver.org/). The version lives in `js/core/version.js` and `package.json`; changes are listed in [CHANGELOG.md](CHANGELOG.md); releases are tagged `vX.Y.Z`.

## Disclaimer

Not a medical device. Provided “as is”, without warranty of any kind; any liability is excluded to the extent permitted by law. See [DISCLAIMER.md](DISCLAIMER.md).
ResMed, Stellar, AirSense, AirCurve, Lumis and Astral are trademarks of ResMed Ltd. This project is not affiliated with ResMed or with OSCAR.

## License

[The Unlicense](LICENSE) – public domain. Bundled third-party libraries keep their MIT licenses, see [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
