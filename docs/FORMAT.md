# ResMed data export format – notes for developers

This describes the file layout atemAPNOE reads, as observed in data exports of a **ResMed Stellar 150** (format generation `22_STELLAR_150V4`). The Stellar 150 exports to a USB stick; other ResMed devices write a similar folder to an SD card. It is reverse-engineered, incomplete and not endorsed by ResMed. Other device families (AirSense 10/11, AirCurve, Lumis, Astral) use related but different layouts. All examples below are generic or come from the synthetic `demo-data/`.

> The complete, standalone format reference (byte layouts, all STR channels, `.tgt` key mappings, time model, sentinels, self-tests, privacy map, errata) is [RESMED_STELLAR150_FORMAT_REFERENCE.md](RESMED_STELLAR150_FORMAT_REFERENCE.md). This file keeps the short overview and atemAPNOE's own archive formats.

## Folder layout

```
STR.edf                     daily summary records (one EDF record per usage day)
SCH.edf  SEV.edf  AEV.edf   EDF+ annotation logs: settings changes, mask on/off, alarms/battery
Identification.tgt          device identity (product, model, serial number)
SETTINGS/*.tgt              current settings (two programs), common settings, target info
DATALOG/YYYYMMDD/           detailed sessions, folder = calendar date of the session start
  YYYYMMDD_HHMMSS_BRF.edf   flow (25 Hz)
  YYYYMMDD_HHMMSS_BRP.edf   pressure (25 Hz)
  YYYYMMDD_HHMMSS_EVE.edf   respiratory events (EDF+)
  YYYYMMDD_HHMMSS_BBB.edf   per-breath values (EDF+ text annotations)
  YYYYMMDD_HHMMSS_SAD.edf   oximetry (pulse, SpO₂; 1 Hz)
ERRORLOG/                   errorLog.txt (ring buffer), errorLogOneShot.txt, fsversion.txt
*.crc                       checksum next to every .edf / .tgt
```

## EDF / EDF+ basics

- Header: 256 bytes + 256 bytes per signal, ASCII, space-padded. Samples are little-endian int16.
- Physical value = `(digital − digMin) · (physMax − physMin) / (digMax − digMin) + physMin`.
- Values outside `[digMin, digMax]` are sentinels for “not recorded” (e.g. `−1` in SAD without an oximeter, `255` for SpO₂ in STR).
- The patient field is anonymised (`X X X X`). The **recording field contains the serial number** after `SRN=` – treat it as personal data.
- Start date/time in the header are **device wall-clock time without a time zone**.
- Waveform files (BRF/BRP/SAD) use 60-second records; the last record is zero-padded beyond the real end of the session. The real end comes from the `Recording ends` annotation in EVE/BBB.
- EDF+ files have reserved field `EDF+D` and one signal `EDF Annotations`. Each record starts with an empty time-keeping TAL `+0␔␔␀`, followed by TALs of the form `+onset␕duration␔text␔␀`. ResMed writes one event per record.

## STR.edf

- Record duration 86 400 s; the first record starts at 12:00 – a **usage day runs from noon to noon**.
- About 77 signals with one sample per record, except `onTime`/`offTime` with 40 samples: minutes since 12:00 for each mask-on interval (`0/0` = unused slot).
- `maskDuration` (minutes) and `ahi`/`ai` (events per hour) are the device's own daily values. The AHI equals `(apnoeas + hypopnoeas) / (maskDuration / 60)`, which allows a self-test against EVE.
- Percentile signals come in groups of four: `…5`, `…Median`, `…95`, `…Max` (leak, pressure support, respiratory rate, SpO₂, Ti, tidal volume, minute ventilation, alveolar ventilation, IPAP, EPAP, I:E).
- `patientHeight` is health-related personal data.

## Annotation logs

| File | Typical texts |
|---|---|
| SCH.edf | `IPAP:old:new`, `PEEP:…`, `Pressure_Support:…`, `Ti_min:…`, `Breath_Rise_Time:…`, `Time:old:new` (clock change), `Pathology:old:new` (**diagnosis – health data**) |
| SEV.edf | `Mask_On`, `Mask_Off` |
| AEV.edf | alarms and power events, e.g. `Internal_Battery_Use_On_():0.00` |
| EVE (per session) | `Apnea` (duration 10–18 s), `Hypopnea` (duration 0), `Recording starts`, `Recording ends` |
| BBB (per session) | one TAL per breath with 13 `key:value` texts: `Trig`, `Cycle`, `PS`, `Leak`, `TiVol`, `MinVol`, `EPAP`, `RR`, `Ti`, `TE`, `O2`, `IE`, `AMV`. IPAP = EPAP + PS. `O2:000`/`RR:00` mean “not available”. |

The Stellar 150 does not classify apnoeas as obstructive or central.

## .tgt files

Plain text, one `#KEY value` per line. Numeric settings are **hexadecimal** with a key-specific scale (e.g. pressures in 0.2 cmH₂O steps, times in 0.05 s steps). The `.crc` beside each `.tgt` is a little-endian CRC-32 (IEEE) of the file content.

| Key | Meaning |
|---|---|
| `#SRN` | serial number (**personal data**) |
| `#PNA`, `#SID`, `#FGT`, `#MID`, `#VID` | product name, model id, format generation, machine/variant id |
| `#MOP` | mode (4 = iVAPS on Stellar) |
| `#PAT` | pathology / diagnosis (**health data**) |
| `#PHT` | patient height (**health data**) |
| `#RTX`, `#WP1`, `#WP2` | free-text labels (may contain names) |

Keys atemAPNOE does not know are shown raw.

## Checksums

- `.tgt`: CRC-32 as above – verified.
- `.edf`: an 8-byte `.crc` whose algorithm is unknown – structure is verified instead (header length, record count × record size = file size).

## Error log

`errorLog.txt` is a fixed-size ring buffer of 100-byte CRLF lines. The first line holds the current write position; entries look like `YYYY-MM-DD_HH-MM-SS <source> <module> <code>`.

## Synthetic demo data

`tools/make-demo-data.js` writes a complete export in this layout with invented values (fixed seed, placeholder serial number, no diagnosis or height). Expected values for the tests are written to `tests/demo-expected.json`.

Partial exports for the archive tests are written to `demo-data-parts/` (see its `README.txt`): an older export of the same device whose last day is still in progress, an export of another device, a copy with one modified day, and an export after the device data was reset.

## Device archive (atemAPNOE's own format)

### Browser storage

IndexedDB database `atemapnoe` (version 1):

| Store | Key | Content |
|---|---|---|
| `machines` | `key` | device: serial, product (`PNA`), model (`SID`), format generation, label, created/updated, last import/backup |
| `imports` | `id` (index `machineKey`) | one record per import: sequence number, time, source name, app/parser version, fingerprint, file list `[{path, sha, size, kind}]`, report summary, resolution and decisions |
| `blobs` | SHA-256 (hex) | original file content, gzip-compressed when that saves at least 10 % (`gz` flag) |
| `meta` | `k` | `enabled` (opt-in flag) |

`machineKey` = first 16 hex digits of SHA-256(`PNA|SID|SRN`), so the serial number does not appear in keys or file names.

### Fingerprint and comparison

For every export atemAPNOE computes a fingerprint: device identity, files with SHA-256, per STR day a signature of all raw values plus usage mask, AHI/AI and on/off intervals, per session start, duration, end marker and file types, the settings-change log (SCH) and the start points of STR and SCH. Comparison with the archive state (all previous imports folded in order) classifies each day and session as *added*, *same*, *extended* (archive version was a prefix: day still in progress or incomplete session), *older* (archive is more complete) or *conflict*, and the whole export as `new-machine`, `extends`, `duplicate`, `no-overlap`, `conflicts` or `blocked`.

When an archive is opened, root files of each import appear as `imports/<seq>/…` in a virtual export and each session's files are taken from the import chosen by the fold. The parser merges STR day by day (explicit decision first, then the newest export), deduplicates SCH/SEV/AEV entries and unites error-log entries.

### Backup file `.atemapnoe`

A ZIP file (method *stored*, UTF-8 names) for one device:

```
manifest.json     {"format":"atemapnoe-backup","formatVersion":1,"createdAt",…,"app":{name,version,repository},"machine":{…},"imports":[…]}
files/<sha256>    original files, uncompressed
README.txt        short notice (contains health data and serial number)
```

Restoring verifies every file against its SHA-256 and merges the imports one by one with the same comparison; conflicts keep the archive version unless the backup records a different decision.
