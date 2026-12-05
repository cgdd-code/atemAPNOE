# ResMed SD card format – notes for developers

This describes the file layout astralAPNOE reads, as observed on a **ResMed Stellar 150** (format generation `22_STELLAR_150V4`). It is reverse-engineered, incomplete and not endorsed by ResMed. Other device families (AirSense 10/11, AirCurve, Lumis, Astral) use related but different layouts. All examples below are generic or come from the synthetic `demo-data/`.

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

Keys astralAPNOE does not know are shown raw.

## Checksums

- `.tgt`: CRC-32 as above – verified.
- `.edf`: an 8-byte `.crc` whose algorithm is unknown – structure is verified instead (header length, record count × record size = file size).

## Error log

`errorLog.txt` is a fixed-size ring buffer of 100-byte CRLF lines. The first line holds the current write position; entries look like `YYYY-MM-DD_HH-MM-SS <source> <module> <code>`.

## Synthetic demo data

`tools/make-demo-data.js` writes a complete card in this layout with invented values (fixed seed, placeholder serial number, no diagnosis or height). Expected values for the tests are written to `tests/demo-expected.json`.
