# ResMed Stellar 150 – data export format reference

A standalone, implementation-oriented description of the files a **ResMed Stellar 150** writes when its data is exported. The Stellar 150 exports to a **USB stick**; other ResMed devices (e.g. AirSense, AirCurve) write the same kind of folder to an **SD card**, so this document speaks of the *export* (the folder on the export medium) rather than of a card. Everything needed to write a parser from scratch, in any language and independent of atemAPNOE, is collected here. It consolidates an initial byte-level analysis and an independent audit of that analysis. Where the audit corrected the analysis, only the corrected statement is given; the corrections are listed in [§16](#16-errata-mistakes-to-avoid).

> **Provenance and privacy.** All statements were derived from **one real export** of a single device (format generation `22_STELLAR_150V4`, about a hundred EDF files, a few dozen sessions, several months of daily records) and cross-checked against each other and against open-source implementations.
>
> This document contains **no data from that export**: no serial number, diagnosis, body height, therapy values or dates. Every example value is invented. Counts and value ranges are only given where they describe the *format*.

**Confidence labels**

| Label | Meaning |
|---|---|
| **[V]** | verified directly from the bytes, often by several independent cross-checks |
| **[H]** | hypothesis: plausible and consistent with the data, but not proven |
| **[X]** | confirmed by an external implementation (OSCAR, see [§15](#15-reference-implementation-and-external-sources)) |
| **[D]** | design rule, i.e. how a robust parser should behave |

---

## Contents

1. [Rules that matter most](#1-rules-that-matter-most)
2. [Export layout and file routing](#2-export-layout-and-file-routing)
3. [Device identity](#3-device-identity)
4. [EDF files: header, signals, samples, integrity](#4-edf-files-header-signals-samples-integrity)
5. [EDF+ annotation files (TAL)](#5-edf-annotation-files-tal)
6. [Session files (DATALOG)](#6-session-files-datalog)
7. [STR.edf – daily summary](#7-stredf--daily-summary)
8. [SCH, SEV, AEV – device-wide logs](#8-sch-sev-aev--device-wide-logs)
9. [.tgt settings files](#9-tgt-settings-files)
10. [ERRORLOG](#10-errorlog)
11. [Time model](#11-time-model)
12. [Derived values and self-tests](#12-derived-values-and-self-tests)
13. [Personal and health data map](#13-personal-and-health-data-map)
14. [Several exports of the same device](#14-several-exports-of-the-same-device)
15. [Reference implementation and external sources](#15-reference-implementation-and-external-sources)
16. [Errata: mistakes to avoid](#16-errata-mistakes-to-avoid)
17. [Open questions](#17-open-questions)

---

## 1. Rules that matter most

**Headers and integrity**

1. The EDF header is **standard EDF/EDF+**. Use the normal offsets. Non-EDF+ files carry `EDF` in the reserved field at offset 192, annotation files carry `EDF+D`. **[V]**
2. Integrity check: `filesize == hdrsize + nrec × ΣNR × 2` holds for every EDF file. The 8-byte EDF `.crc` files cannot be reproduced with any known algorithm, so treat them as advisory only. The 4-byte `.tgt` `.crc` files are plain CRC-32 (zlib), stored little-endian. **[V]**

**Sessions and events**

3. **Session end** = start + onset of `Recording ends` in EVE or BBB (both are identical). It is *not* start + BRF records × 60 s: the last 60-s waveform record is zero-padded. **[V]**
4. **Apnoea events have a duration** (about 10–18 s); hypopnoeas have duration 0. Always read the duration field of a TAL. **[V]**

**Time**

5. Device time is **local wall-clock time without a time zone**. Epoch numbers written by the device are local time too, so no UTC offset can be derived from them. A SCH entry `Time:<old>:<new>` is a **clock change**. **[V]**
6. A **usage day runs from 12:00 to 12:00**. STR record *r* covers `[headerStart + r·86400 s, +86400 s)`. `onTime`/`offTime` are **minutes since that noon**. A session that starts before 12:00 belongs to the previous day. **[V] [X]**

**Values**

7. **Sentinels**: a raw sample outside `[digMin, digMax]` means "not recorded". Map it to `null` and never scale it.
   - SAD pulse/SpO₂ without an oximeter is **−1** (`0xFFFF`), not 0.
   - STR SpO₂ channels are **255**.
   - Empty STR records contain 0 in many channels whose `digMin > 0`.
   - BBB `O2:000` means "no oximeter".

   **[V]**
8. STR labels are **truncated to 16 characters** (`numberOfMaskEven`, `triggerRatioSpon`). Match on the truncated form. **[V]**

**Settings**

9. SCH entries have the form **`Key:<old>:<new>`**. The *last* value is the new state. **[V]**
10. `.tgt` numeric values are **hexadecimal ASCII**. Keep raw strings and decode only through verified mappings ([§9.3](#93-verified-key-mappings)). **[V] [D]**
11. **Health data in the export** goes beyond the measurements:
    - the diagnosis (`#PAT`, SCH `Pathology`)
    - the body height (`#PHT`, SCH `Height`, STR `patientHeight`)

    The serial number is in every EDF header and in two `.tgt` files ([§13](#13-personal-and-health-data-map)). **[V]**

---

## 2. Export layout and file routing

```
<export root>/
├── Identification.tgt  (+ .crc, 4 B)   device identity (plain text)
├── STR.edf             (+ .crc, 8 B)   daily summary, 1 record per usage day
├── SCH.edf             (+ .crc)        settings-change log (EDF+D)
├── SEV.edf             (+ .crc)        usage / device events (EDF+D)
├── AEV.edf             (+ .crc)        alarm / power events (EDF+D)
├── DATALOG/
│   └── YYYYMMDD/                        one folder per calendar date of session start
│       ├── YYYYMMDD_HHMMSS_BRF.edf     flow, 25 Hz
│       ├── YYYYMMDD_HHMMSS_BRP.edf     mask pressure, 25 Hz
│       ├── YYYYMMDD_HHMMSS_SAD.edf     pulse + SpO₂, 1 Hz
│       ├── YYYYMMDD_HHMMSS_EVE.edf     respiratory events (EDF+D)
│       ├── YYYYMMDD_HHMMSS_BBB.edf     breath-by-breath values (EDF+D)
│       └── … each with a .crc (8 B)
├── SETTINGS/
│   ├── SettingsCommonInfo.tgt  (+ .crc)   device / comfort settings, program names
│   ├── SettingsInfo.tgt        (+ .crc)   therapy program 1
│   ├── SettingsInfo2.tgt       (+ .crc)   therapy program 2
│   └── SettingsTargetInfo.tgt  (+ .crc)   #SRN + #VID (binds settings to the device)
└── ERRORLOG/
    ├── errorLog.txt          100 000 B, ring buffer
    ├── errorLogOneShot.txt    10 000 B, observed: spaces only
    └── fsversion.txt          file-system / firmware tag, e.g. FS000-xxxx
```

Facts about this layout:
- Every data file has a `.crc` with the same base name. The `ERRORLOG/*.txt` files have none. **[V]**
- The session ID `YYYYMMDD_HHMMSS` is the session start in device time. It equals the EDF header start date and time (verified for every file). **[V]**
- The folder `DATALOG/YYYYMMDD` is the calendar date of the session start, *not* the usage day. **[V]**

**Routing** (match on the base name, case-insensitive; do not rely on the folder) **[D]**:

| Pattern | Parser |
|---|---|
| `STR.edf`, `SCH.edf`, `SEV.edf`, `AEV.edf` | root EDF / EDF+ |
| `^(\d{8})_(\d{6})_([A-Z0-9]{3})\.edf$` | session file of ID `$1_$2`, type `$3` |
| `Identification.tgt` | identity |
| `Settings*.tgt` | settings |
| `errorLog.txt`, `errorLogOneShot.txt`, `fsversion.txt` | error log / version |
| `*.crc` | pair with the file of the same base name |
| `.DS_Store`, `._*`, `Thumbs.db`, `desktop.ini` | ignore (OS artefacts from copying the export) |
| anything else | keep as "unknown", warn, do not fail |

Other session types exist on other ResMed devices (`PLD`, `CSL`, `SA2` …) **[X]**. Accept unknown three-letter types and warn. An export from an AirSense 11 uses `Identification.json` instead of `.tgt`; that is a different format generation.

---

## 3. Device identity

`Identification.tgt` (plain text, `#KEY value` per line):

| Key | Meaning | Encoding |
|---|---|---|
| `#FGT` | format generation, e.g. `22_STELLAR_150V4` | text |
| `#PNA` | product name, e.g. `Stellar_150` | text |
| `#SID` | device / board part number | text |
| `#SRN` | **serial number**, 18 digits with leading zeros | decimal text |
| `#MID` | machine ID (Stellar 150: 27) | **hex** (`1B`) |
| `#VID` | version ID | decimal |

The same `SRN`, `MID` and `VID` appear in the record field of **every** EDF header (`SRN=<18 digits>  MID=<dec>  VID=<dec>`, see [§4.1](#41-header-256-bytes)). `SettingsTargetInfo.tgt` repeats `#SRN` and `#VID`. **[V]**

**Identity check [D]:** the serial number must be identical in `Identification.tgt`, `SettingsTargetInfo.tgt` and all EDF record fields. A mismatch means a mixed export (files from two devices or exports) or modified files. Warn, or refuse when merging into an archive. A stable device key is `hash(PNA | SID | SRN)`; it keeps the serial number out of keys and file names.

---

## 4. EDF files: header, signals, samples, integrity

### 4.1 Header (256 bytes)

All fields are ASCII, padded on the right with spaces. **[V]**

| Offset | Length | Field | Observed content |
|---|---|---|---|
| 0 | 8 | version | `0` |
| 8 | 80 | patient ID | always `X X X X` (placeholder; no patient data in the export) |
| 88 | 80 | recording ID | `Startdate DD-MON-YYYY X X X SRN=<18 digits>  MID=<n>  VID=<n>` |
| 168 | 8 | start date | `dd.mm.yy` |
| 176 | 8 | start time | `hh.mm.ss` |
| 184 | 8 | header size in bytes | `256 + 256·ns` |
| 192 | 44 | reserved | `EDF` (signal files) or `EDF+D` (annotation files) |
| 236 | 8 | number of data records | e.g. `16`, `94` |
| 244 | 8 | record duration [s] | `60` (waveforms), `86400` (STR), `1` (annotations, nominal) |
| 252 | 4 | `ns`, number of signals | `1`, `2`, `77` |

In the recording ID, `SRN=` sits at byte 116 and the digits at 120–137, because the prefix `Startdate DD-MON-YYYY X X X ` has a fixed length of 28 bytes. `MID=` follows at 140. Find the serial number with the regex `/SRN=(\d+)/` rather than a fixed offset. **[V]**

Two-digit years: interpret `yy` as 2000 + yy (the clock may show an older default date, see [§10](#10-errorlog)). **[D]**

### 4.2 Signal headers (`ns × 256` bytes from offset 256)

The fields are stored column-wise: all labels first, then all transducer fields, and so on. For signal *i* of *n* (`n = ns`):

| Field | Length | Offset |
|---|---|---|
| label | 16 | `256 + 16i` |
| transducer | 80 | `256 + 16n + 80i` |
| physical unit | 8 | `256 + 96n + 8i` |
| physical min | 8 | `256 + 104n + 8i` |
| physical max | 8 | `256 + 112n + 8i` |
| digital min | 8 | `256 + 120n + 8i` |
| digital max | 8 | `256 + 128n + 8i` |
| prefiltering | 80 | `256 + 136n + 80i` |
| **NR** (samples per record) | 8 | `256 + 216n + 8i` |
| reserved | 32 | `256 + 224n + 32i` |

Observed field contents **[V]**:
- The transducer field holds the **1-based signal index** (STR: `1` … `77`).
- The prefiltering field holds `No Filter`.
- Labels are truncated at 16 characters.
- Units are ASCII: `cmH20` with a zero, `l/min`, `ev/h`, `ml`, `l`, `s`, `ms`, `%`, `bpm`, `min`, `cm`.

### 4.3 Data records and scaling

- Data starts at `hdrsize`.
- Each record holds, for each signal in order, `NR_i` samples of **int16 little-endian** (two's complement).
- A record is `ΣNR × 2` bytes long.

**[V]**

```
phys = physMin + (raw − digMin) × (physMax − physMin) / (digMax − digMin)
raw ∉ [digMin, digMax]  →  null   ("not recorded")          [V] [D]
```

### 4.4 Integrity

**Structure formula [V]**, which held for every EDF file of the analysed export:

```
hdrsize == 256 + 256·ns
filesize == hdrsize + nrec × ΣNR × 2
```

If the file is shorter, it is truncated. Read only the complete records and warn. **[D]**

**CRC files:**
- A `.tgt` file's `.crc` is 4 bytes: CRC-32 (IEEE, reflected poly `0xEDB88320`, init and xor-out `0xFFFFFFFF`, i.e. `zlib.crc32`) over the whole `.tgt` file, stored as uint32 little-endian. Verified for every `.tgt` file. **[V]**
- An EDF file's `.crc` is 8 bytes. No match was found for any of these:
  - all common CRC-32 variants (with and without inversion, init 0)
  - CRC-32C and CRC-16 families
  - seven CRC-64 variants
  - Adler-32

  The test ranges were the whole file, the header, the data and several sub-ranges. The bytes were read as one uint64 (LE/BE) or as two uint32. **Treat EDF CRCs as advisory**; use the structure formula instead. **[V]** Synthetic test data can use any value.

---

## 5. EDF+ annotation files (TAL)

This applies to `SCH`, `SEV`, `AEV`, `*_EVE` and `*_BBB`:
- `ns = 1`, label `EDF Annotations`, reserved field `EDF+D`.
- The nominal record duration of 1 s has no meaning.

**[V]**

| File | NR | Record bytes | Content per record |
|---|---|---|---|
| SCH / SEV / AEV | 50 | 100 | time-keeping TAL + one event TAL |
| EVE | 20 | 40 | time-keeping TAL + one event TAL |
| BBB | 66 | 132 | time-keeping TAL + one breath (several texts) |

**TAL grammar** (EDF+ standard; ResMed writes one event per record) **[V]**:

```
+0 \x14 \x14 \x00                       time-keeping TAL at the start of every record
+<onset>[\x15<duration>]\x14<text>\x14[<text>\x14…]\x00
\x00 … \x00                             zero padding to the end of the record
```

- `onset` is seconds relative to the file's header start time, with optional decimals and an optional sign.
- `duration` is seconds. It is **present and non-zero for apnoeas** ([§6.4](#64-eve--respiratory-events)).
- A robust TAL regex [D] (applied to each `\x00`-terminated TAL of a record, skipping TALs without text):

```js
/^([+-]\d+(?:\.\d*)?)(?:\x15(\d+(?:\.\d*)?)?)?\x14([\s\S]*)$/   // texts = $3.split('\x14').filter(Boolean)
```

Process **every** TAL of a record, not only the first one. Unknown texts must be kept raw and reported, never dropped silently. **[D]**

Example: an invented BBB record, shown as text with control bytes.

```
+0\x14\x14\x00+512.84\x150\x14Trig:1\x14Cycle:1\x14PS:04.2\x14Leak:006\x14TiVol:0480\x14MinVol:07.1\x14EPAP:07.0\x14RR:15\x14Ti:01.10\x14TE:02.60\x14O2:000\x14IE:0.42\x14AMV:05.0\x14\x00\x00…
```

---

## 6. Session files (DATALOG)

A *session* is one mask-on phase. A night is often split into several sessions by short mask-off breaks (gaps of 1–10 minutes). Sessions can cross midnight, and the gaps between sessions are always positive. **[V]**

All five files of a session share the session ID. For each session, the following are identical **[V]**:
- the BRF, BRP and SAD record counts
- `Recording ends` in EVE and BBB

### 6.1 BRF – flow

| Signal | Unit | phys | dig | NR / 60-s record | Rate |
|---|---|---|---|---|---|
| `Flow` | l/min | −110 … 260 | −11000 … 26000 | 1500 | 25 Hz |

### 6.2 BRP – mask pressure

| Signal | Unit | phys | dig | NR | Rate |
|---|---|---|---|---|---|
| `Pressure` | cmH₂O (header: `cmH20`) | 0 … 50 | 0 … 5000 | 1500 | 25 Hz |

Waveforms are written in whole 60-s records. **The last record is zero-padded** after the real end. Cut the waveform at the session end ([§1](#1-rules-that-matter-most) rule 3) and do not draw the padding as pressure 0. **[V]**

### 6.3 SAD – pulse and SpO₂

| Signal | Unit | phys / dig | NR | Rate |
|---|---|---|---|---|
| `Pulse` | bpm | 18 … 300 | 60 | 1 Hz |
| `SaO2` | % | 40 … 100 | 60 | 1 Hz |

Without an oximeter, **every sample is −1** (`0xFFFF`), which lies below `digMin` and therefore means "not recorded". **[V]**

### 6.4 EVE – respiratory events

Each file contains `Recording starts` (onset 0), the events, and `Recording ends` (onset = real session length). **[V]**

| Text | Duration | Notes |
|---|---|---|
| `Hypopnea` | 0 | point event |
| `Apnea` | **10–18 s observed** | the Stellar 150 does not classify apnoeas as obstructive or central |

Other ResMed devices write further event texts **[X]**: `Obstructive Apnea`, `Central Apnea`, `Arousal`/`RERA`, `Flow Limitation`, `Periodic Breathing`, `Cheyne Stokes Respiration`. Accept them generically.

### 6.5 BBB – breath-by-breath values

Each record is one breath (13 `Key:value` texts) plus the start and end records, so `nrec = breaths + 2`. The values have a fixed width with leading zeros; parse them as floats. **[V]**

| Key | Width | Meaning | Status |
|---|---|---|---|
| `Trig` | 1 | how inspiration was triggered: **1 = spontaneous**, 2 = machine (backup rate) | [V] share of `Trig=1` per day = STR `triggerRatioSpon` |
| `Cycle` | 1 | how inspiration ended: **1 = spontaneous**, 2/3 = machine or time-limited | [V] for 1; meaning of 2 vs. 3 [H] (3 = Ti max reached?) |
| `PS` | `NN.N` | pressure support, cmH₂O | [V] |
| `Leak` | `NNN` | leak, l/min | [V] |
| `TiVol` | `NNNN` | tidal volume, ml | [V] |
| `MinVol` | `NN.N` | minute ventilation, l/min | [V] |
| `EPAP` | `NN.N` | expiratory pressure, cmH₂O (IPAP = EPAP + PS) | [V] |
| `RR` | `NN` | respiratory rate, /min; 0 for the first breaths (rolling value) → n/a | [V] |
| `Ti` | `NN.NN` | inspiration time, s | [V] |
| `TE` | `NN.NN` | expiration time, s | [V] |
| `O2` | `NNN` | SpO₂ %; `000` = no oximeter | [V] |
| `IE` | `N.NN` | I:E ratio | [V] |
| `AMV` | `NN.N` | alveolar minute ventilation, l/min (iVAPS control variable) | [V] matches STR `va*` |

### 6.6 Edge cases [D]

- **Missing session files** (e.g. only BRF and EVE): build the session from what exists and warn.
- **Header start date implausible:** fall back to the timestamp in the file name. OSCAR has a fix for corrupted ResMed start dates. **[X]**
- **Session end:**
  - Without EVE or BBB, use the BRF duration, clamped to the next session's start.
  - Keep sessions sorted by start.
- **Data volume:** 25-Hz waveforms are about 1.3 MB per channel and hour of raw data. Load them lazily per selected night and downsample for overview charts (min/max per pixel bucket).

---

## 7. STR.edf – daily summary

### 7.1 Time model [V] [X]

- The header start is the first noon (12:00:00) of the recording period.
- Record *r* covers `[start + r·86400 s, start + (r+1)·86400 s)`.
- `onTime[k]` and `offTime[k]` are minutes since that noon (0–1440). Pair them by index, and stop at the first unused pair (both 0, after the first slot).
- Edge cases:
  - `offTime == 1440` ends the interval exactly at the window end.
  - `onTime[0] == 0 && offTime[0] > 0` means the mask was already on at noon, so clamp the start to the window start.
  - Mask-on phases shorter than about one minute can be missing from the minute grid; SEV has them to the second.
- Records **without usage** exist (all-zero metrics) and are normal.

### 7.2 Record layout

- 77 signals, 155 int16 per record, i.e. 310 bytes.
- Order: `onTime[40]`, `offTime[40]`, then 75 single-sample metrics.

**[V]**

| # | Label (as stored) | Unit | phys | dig | NR | Scale |
|---|---|---|---|---|---|---|
| 0 | onTime | min | 0–1439 | 0–1439 | 40 | 1 |
| 1 | offTime | min | 0–1439 | 0–1439 | 40 | 1 |
| 2 | numberOfMaskEven | – | 0–255 | 0–255 | 1 | 1 |
| 3 | maskDuration | min | 0–1440 | 0–1440 | 1 | 1 |
| 4 | operatingMode | code | 0–5 | 0–5 | 1 | 1 |
| 5 | usedMask | code | 0–5 | 0–5 | 1 | 1 |
| 6 | respRate | bpm | 5–60 | 5–60 | 1 | 1 |
| 7 | startPressure | cmH₂O | 4–20 | 20–100 | 1 | 0.2 |
| 8 | cpapPressure | cmH₂O | 4–20 | 20–100 | 1 | 0.2 |
| 9 | startEPAP | cmH₂O | 2–25 | 10–125 | 1 | 0.2 |
| 10 | ipap | cmH₂O | 2–40 | 10–200 | 1 | 0.2 |
| 11 | epap | cmH₂O | 2–25 | 10–125 | 1 | 0.2 |
| 12 | ai | ev/h | 0–240 | 0–2400 | 1 | 0.1 |
| 13 | ahi | ev/h | 0–240 | 0–2400 | 1 | 0.1 |
| 14 | triggerRatioSpon | % | 0–100 | 0–200 | 1 | 0.5 |
| 15 | cycleRatioSpont | % | 0–100 | 0–200 | 1 | 0.5 |
| 16 | patientHeight | cm | 110–250 | 110–250 | 1 | 1 |
| 17 | alveolarMinVol | l/min (header: `l`) | 1–30 | 10–300 | 1 | 0.1 |
| 18 | ivapsRespRate | bpm | 8–30 | 8–30 | 1 | 1 |
| 19 | minPressSupport | cmH₂O | 0–20 | 0–100 | 1 | 0.2 |
| 20 | maxPressSupport | cmH₂O | 0–30 | 0–150 | 1 | 0.2 |
| 21 | tiMin | s | 0.1–4 | 2–80 | 1 | 0.05 |
| 22 | tiMax | s | 0.1–4 | 2–80 | 1 | 0.05 |
| 23 | riseTime | ms | 100–900 | 100–900 | 1 | 1 |
| 24 | fallTime | ms | 0–400 | 0–400 | 1 | 1 |
| 25 | triggerSens | code | 0–4 | 0–4 | 1 | 1 |
| 26 | cycleSens | code | 0–4 | 0–4 | 1 | 1 |
| 27 | ti | s | 0.1–4 | 2–80 | 1 | 0.05 |
| 28 | autoEPAPEnable | 0/1 | 0–1 | 0–1 | 1 | 1 |
| 29 | minAutoEPAP | cmH₂O | 2–25 | 10–125 | 1 | 0.2 |
| 30 | maxAutoEPAP | cmH₂O | 2–25 | 10–125 | 1 | 0.2 |
| 31 | hiPrsAlarmEn | 0/1 | 0–1 | 0–1 | 1 | 1 |
| 32 | hiPrsAlarm | cmH₂O | 4–45 | 4–45 | 1 | 1 |
| 33–36 | ie5, ieMedian, ie95, ieMax | ratio | 0.01–4 | 1–400 | 1 | 0.01 |
| 37–40 | leak5, leakMedian, leak95, leakMax | l/min | 0–120 | 0–120 | 1 | 1 |
| 41–44 | ps5, psMedian, ps95, psMax | cmH₂O | 0–30 | 0–300 | 1 | 0.1 |
| 45–48 | rr5, rrMedian, rr95, rrMax | bpm | 0–60 | 0–60 | 1 | 1 |
| 49–52 | spO25, spO2Median, spO295, spO2Max | % | 40–100 | 40–100 | 1 | 1 |
| 53–56 | ti5, tiMedian, ti95, tiMaxSt | s | 0.1–4 | 2–80 | 1 | 0.05 |
| 57–60 | tv5, tvMedian, tv95, tvMax | ml | 0–3000 | 0–3000 | 1 | 1 |
| 61–64 | mv5, mvMedian, mv95, mvMax | l/min (header: `l`) | 0–60 | 0–600 | 1 | 0.1 |
| 65–68 | va5, vaMedian, va95, vaMax | l/min | 0–30 | 0–300 | 1 | 0.1 |
| 69–72 | ipp5, ippMedian, ipp95, ippMax | cmH₂O | 0–40 | 0–200 | 1 | 0.2 |
| 73–76 | epp5, eppMedian, epp95, eppMax | cmH₂O | 0–25 | 0–125 | 1 | 0.2 |

Suffixes: `5` = 5th percentile, `Median`, `95` = 95th percentile, `Max` (over the usage day). **[V]**

### 7.3 Codes and sentinels

| Field | Known codes | Status |
|---|---|---|
| `operatingMode` | 2 = S/T (spontaneous/timed), 4 = iVAPS; 0, 1, 3, 5 unknown | [V] for 2 and 4 |
| `usedMask` | 0 = nasal, 3 = full face; pillows code unknown. Probably the mask setting when the record was written, **not** the mask used most that day | [V] codes, [H] semantics |
| `triggerSens`, `cycleSens` | ordinal 0–4 (sensitivity levels) | [H] |

> **Warning:** OSCAR's S9/AirSense mode and mask tables use a **different encoding** (e.g. 9 = iVAPS there). Do not apply them to the Stellar. **[X]**

Sentinels **[V]**:
- `spO2*` = 255 means no oximeter.
- In empty or partial records, many channels contain 0 although their `digMin > 0` (e.g. `startPressure`, `patientHeight`, `ti*`, `ie*`).
- Generic rule: any raw value outside `[digMin, digMax]` becomes `null`.

`maskDuration` ≈ Σ(offTime − onTime), with occasional deviations of a few minutes caused by rounding. **[V]**

### 7.4 The last record of an export

The last STR record can belong to a usage day that was **still in progress** at export time (the noon-to-noon window had not ended). A later export of the same device contains the completed record for that day with a longer `maskDuration` and more intervals. When merging exports, prefer the newer record for that day ([§14](#14-several-exports-of-the-same-device)). **[V]** for the mechanism, [D] for the merge rule.

---

## 8. SCH, SEV, AEV – device-wide logs

All three are EDF+D files with onsets relative to their own header start. They do **not** cover the same periods: each file starts when the device (re)creates it. SEV, for example, may start long after STR. Use STR as the primary usage timeline. **[V]**

### 8.1 SCH – settings-change log

- One entry per change, in the form `Key:<old>:<new>`. The direction was proven through chains such as `X:a:b`, then `X:b:c`. **[V]**
- Framed by `Recording starts` and `Recording ends`.
- Keys observed **[V]**:

| Group | Keys |
|---|---|
| Pressures | `IPAP`, `PEEP`, `Pressure_Support`, `PS_min`, `PS_max`, `Min_EPAP`, `Max_EPAP` |
| Timing | `Ti_min`, `Insp_Time_Max`, `Breath_Rise_Time` |
| Mode | `Therapy_Mode` (values `SPONT_TIMED`, `IVAPS`) |
| iVAPS | `IVAPS_Backup_Rate`, `IVAPS_Target_Alv_Minute_Vent` |
| Switches | `Auto_EPAP` (`OFF`/`ON`), `Alarm_Switch_NonVentedMask` (`OFF`/`ON`) |
| Mask | `Mask_Type` (`FULLFACE`, `PILLOW`, `NASAL`) |
| **Health data** | `Pathology` (diagnosis / patient category), `Height` (body height) |
| Clock | `Time:<oldEpoch>:<newEpoch>` – **clock change**; epochs are device-local seconds since 1970 |

- Treat unknown keys as raw `key/old/new` triples. **[D]**
- SCH entries are a good continuity check between exports: every SCH entry of an older export should reappear in a newer export unless the device data was reset. **[D]**

### 8.2 SEV – usage and device events

| Text | Meaning |
|---|---|
| `Mask_On` / `Mask_Off` | mask phase start / end; not strictly alternating (two `Mask_Off` in a row occur) |
| `Circuit_Learn_Mode_Passed` | circuit calibration passed |
| `USB_Mounted` / `USB_Unmounted` | export medium (USB stick) access, e.g. at export time |
| `Recording starts` / `Recording ends` | log frame |

Keep events raw and tolerate unpaired events. **[V] [D]**

### 8.3 AEV – alarm and power events

Observed: `Internal_Battery_Use_On_():0.00` and `Internal_Battery_Use_Off_():0.00`, plus the frame. The format `Name_():value` suggests parameterised alarm texts; accept arbitrary texts. **[V] [H]**

---

## 9. .tgt settings files

### 9.1 Format [V]

- ASCII text, one `#KEY value\n` per line (key = 3 characters, then a space and the value).
- Values are **hexadecimal** unless the key is a known text or decimal key.
- Text keys: `RTX`, `WP1`, `WP2`, `PNA`, `FGT`, `SID`, `SRN`. Decimal: `SRN`, `VID`. Hex: `MID` and the therapy values.

Parse keys and keep the raw strings. The CRC is described in [§4.4](#44-integrity).

### 9.2 Files

| File | Content |
|---|---|
| `SettingsCommonInfo.tgt` | device / comfort settings, `#PHT` (body height), `#RTX` (user reminder text), `#WP1`/`#WP2` (program names) |
| `SettingsInfo.tgt` | therapy program 1 |
| `SettingsInfo2.tgt` | therapy program 2. In the analysed export, its values matched exactly the *old* values of the SCH changes, i.e. a stored earlier configuration. Do not assume it is an unused spare. [V] for that export |
| `SettingsTargetInfo.tgt` | `#SRN`, `#VID` |

### 9.3 Verified key mappings

Verified through SCH old/new chains or matching STR channels **[V]**:

| Key | Meaning | Decode |
|---|---|---|
| `MOP` | therapy mode | code: 2 = S/T, 4 = iVAPS (others unknown) |
| `MSK` | mask type | code: 0 = nasal, 3 = full face |
| `PAT` | **pathology / patient category (health data)** | code; 2 = `OBSTRUCTIVE`, 3 = `OHS` (SCH names); others unknown |
| `IPP` | IPAP | hex × 0.2 cmH₂O |
| `EPP` | EPAP / PEEP | hex × 0.2 cmH₂O |
| `MAP` / `XAP` | min / max EPAP (Auto-EPAP) | hex × 0.2 cmH₂O |
| `AEE` | Auto-EPAP | 0/1 |
| `SPT` | pressure support | hex × 0.2 cmH₂O |
| `WPM` / `WPA` | PS min / PS max | hex × 0.2 cmH₂O |
| `STP` | start pressure (ramp) | hex × 0.2 cmH₂O |
| `EPS` | start EPAP | hex × 0.2 cmH₂O |
| `IPC` | CPAP pressure | hex × 0.2 cmH₂O |
| `HPA` | high-pressure alarm | hex, cmH₂O |
| `ITN` / `ITX` / `ITT` | Ti min / Ti max / Ti | hex × 0.05 s |
| `IBR` | iVAPS backup rate | hex, /min |
| `WMV` | iVAPS target alveolar ventilation | hex × 0.1 l/min |
| `RST` / `WFT` | rise time / fall time | hex, ms |
| `VTS` / `VCS` | trigger / cycle sensitivity | hex, ordinal |
| `NVM` | non-vented-mask alarm | 0/1 |
| `PHT` | **body height (health data)** | hex, cm |
| `RTX`, `WP1`, `WP2` | reminder text, program names | free text – **may contain personal text** |

Example (invented): `#IPP 46` → 0x46 = 70 → 14.0 cmH₂O.

All other keys stay **unmapped** (display, reminder and alarm configuration such as `RRT`, `LPA`, `LMA`, `WA1–9`, `WS1–9`, `LSO`, `ALV`, `SST`, `SCF`, `WBN`, `LAN`, `TLF`, `W24`, `WDF`, `PRD`, `WSS`, `WEP`, `BKL`, `FLD`, `HID`, `WTM`, `RC*`, `RD*`, `AEA`, `YAA`, `WPP`, `ALR`, `RMP`, `RMT`). Show the key and its raw value; never guess. **[D]**

---

## 10. ERRORLOG

`errorLog.txt` **[V]**:
- Exactly 100 000 bytes, organised as **fixed 100-byte lines** (98 characters + CRLF), padded with spaces.
- The first line is a header like `NNNNN END (Line used by the Ringbuffer)`. NNNNN is probably the ring-buffer write position (entries × 100). [H]
- Entry lines:

```
YYYY-MM-DD_HH-MM-SS TE <MODULE> <message>
regex: /^(\d{4})-(\d\d)-(\d\d)_(\d\d)-(\d\d)-(\d\d)\s+(\S+)\s+(\S+)\s+(.*)$/
```

- Observed modules: `SDC` (SD card / SMBus access errors, e.g. `LastApiError:Failure`) and `VAMAIN` (e.g. `RM_ERROR_VA_MAIN_FILE_READ_RESULT`).
- The rest of the file is spaces; trim each line.
- Timestamps are **not monotonic**: clock changes ([§11](#11-time-model)) and ring-buffer wrap-around both reorder them.
- Entries dated years before the device was set up are most likely the **RTC default date before the clock was first set**, not real events. [H]

Other files **[V]**:
- `errorLogOneShot.txt`: 10 000 bytes; observed as spaces only, i.e. empty.
- `fsversion.txt`: a short version tag (`FSnnn-nnnn`). Keep it raw.

---

## 11. Time model

| Topic | Rule |
|---|---|
| Device time | local wall-clock time, **time zone unknown**. Model the offset as `null` (user-settable), never derive it. [V] |
| Header start | `dd.mm.yy hh.mm.ss` in device time. [V] |
| Annotation onsets | seconds from the file's header start, decimals allowed. [V] |
| Epoch values in SCH `Time:` | seconds since 1970 **in device-local time** (they equal the header wall-clock time). [V] |
| Clock changes | SCH `Time:<old>:<new>`. Mark timestamps around a change and keep both values. [V] |
| Usage day | noon to noon; a session starting before 12:00 belongs to the previous day. [V] [X] |
| Daylight saving | unknown whether the device switches automatically (no data across a DST date). Do **not** convert the fixed 86 400-s STR windows through a time-zone library; compute in naive local time (e.g. treat device time as UTC internally). [D] |

---

## 12. Derived values and self-tests

These relations were verified on every usage day with detailed data. They can be used as automatic self-tests of a parser. **[V]**

| Relation | Rule |
|---|---|
| AHI | `ahi = floor10((Apnea + Hypopnea) / (maskDuration / 60))`, `ai = floor10(Apnea / (maskDuration / 60))`. `floor10` truncates to 0.1; events come from EVE, summed per usage day, and `maskDuration` from STR. |
| Medians | STR `tvMedian`, `rrMedian`, `leakMedian`, `ieMedian`, `psMedian`, `tiMedian`, `eppMedian`, `mvMedian`, `vaMedian` = median of the BBB values of that usage day (`TiVol`, `RR`, `Leak`, `IE`, `PS`, `Ti`, `EPAP`, `MinVol`, `AMV`). |
| Trigger and cycle | `triggerRatioSpon` ≈ share of `Trig=1`; `cycleRatioSpont` ≈ share of `Cycle=1` (0.5-% grid, rounded down). |
| Session end | `Recording ends` in EVE = `Recording ends` in BBB. |
| Durations | BRF, BRP and SAD record counts are equal per session. |
| BBB count | `nrec(BBB) = breaths + 2`. |
| Usage | `maskDuration` ≈ Σ intervals (± a few minutes). |
| Device time vs. file name | header start = session ID timestamp. |
| Settings | `.tgt` values = final values of the SCH chains = STR setting channels of the last day. |

A mismatch in AHI or medians usually means one of these:
- sessions that cross the 12:00 boundary
- sessions missing from `DATALOG`, since the device keeps detailed data only for a limited time

It does not necessarily mean a parser bug.

---

## 13. Personal and health data map

What is **not** in the export **[V]**:
- The EDF patient field is always `X X X X` in every file.
- There are no names and no dates of birth.
- File and folder names contain only dates and times.

What **is** in the export:

| Category | Location |
|---|---|
| **Serial number** (identifies the device and so the person) | every EDF header (record field, `SRN=` at byte 116, digits 120–137); `Identification.tgt` `#SRN`; `SettingsTargetInfo.tgt` `#SRN`. Nowhere else (not in ERRORLOG or CRC files; searched in several encodings). [V] |
| Device identifiers | `Identification.tgt` (FGT, PNA, SID, MID, VID); `MID=`/`VID=` in every EDF header |
| **Diagnosis** (health data) | SCH `Pathology:<old>:<new>`; `#PAT` in `SettingsInfo*.tgt` |
| **Body height** (biometric) | SCH `Height:<old>:<new>`; `#PHT` in `SettingsCommonInfo.tgt`; STR `patientHeight` |
| Free text | `#RTX`, `#WP1`, `#WP2` (defaults like `Custom_Reminder`, `Prog_1`; a user or technician can change them) |
| Behavioural / time data | usage times (STR, SEV), device setup and clock changes (SCH `Time:`), export times (SEV `USB_*`), mask changes, circuit learn times, error-log timestamps |
| Health data in general | all therapy measurements: STR, DATALOG, SEV |

**Recommended handling [D]:**
- Mask the serial number in the UI (e.g. only the last 5 digits).
- Hide the diagnosis and body height by default.
- Exclude all three from exports unless the user opts in.
- Anonymise at the **data-model level** (e.g. JSON export without these fields), not by rewriting binary files. Rewriting EDF files invalidates the `.crc` files, and their algorithm is unknown, so they cannot be recomputed.
- If binary redaction is unavoidable, overwrite the 18 serial digits **in place** with `X` (the length stays the same, so the structure formula still holds), remove the affected `.crc` files and document the redaction.
- A patient-field guard (`/^X( X){3}$/`) detects future firmware that writes real patient data.
- Never commit real exported device data to a repository and never paste it into issues. Test with synthetic data.

---

## 14. Several exports of the same device

The device overwrites old detailed data. Keeping a long history therefore means merging several exports of the same device over time. Rules derived while implementing this in atemAPNOE (verified with synthetic partial exports and with a real export split into two overlapping parts) **[D]**:

**Identity**
- Same device = same `PNA | SID | SRN`.
- Contradicting serial numbers inside one export means a mixed export: refuse it.

**Merging**
- **STR**: merge per usage day.
  - Days present in both exports should have identical raw values; compare a signature over all raw samples of the record.
  - Allowed difference: the older export's **last** day may be a prefix of the newer one (day still in progress, [§7.4](#74-the-last-record-of-an-export)).
  - Any other difference is a real conflict. Let the user decide and keep both versions.
- **Sessions**: same session ID with identical file hashes means the same session.
  - The newer version may be more complete: more file types, a `Recording ends` that was missing before, or a longer waveform whose existing part is unchanged.
  - Any other difference is a conflict.
- **SCH / SEV / AEV**: union of events, de-duplicated by `(absolute time, text)`.
- **Error log**: union of entries.
- **Identification and settings**: take them from the newest export.

**Continuity and duplicates**
- At least one identical day or session proves that two exports overlap.
- A gap without overlap can only be linked through the serial number; ask the user.
- A different STR header start (first noon) between exports suggests the device data was reset or the export comes from a different medium or device.
- SCH entries of the older export missing from the newer one suggest a reset of the device data.
- Store raw files content-addressed (SHA-256). An export whose files are all known is a duplicate.

---

## 15. Reference implementation and external sources

**In this repository** (plain JavaScript, works in browsers and in Node):

| File | Content |
|---|---|
| `js/parser/edf.js` | EDF header, signals, samples, structure formula |
| `js/parser/edfplus.js` | TAL parsing |
| `js/parser/tgt.js` | `.tgt` parsing, CRC-32, verified key mappings |
| `js/parser/errorlog.js` | error log |
| `js/parser/resmed.js` | export data model: routing, sessions, STR days, sentinels, identity checks, multi-export merge |
| `js/analytics/stats.js` | AHI self-test, usage statistics |
| `js/archive/compare.js` | export fingerprint and merge / conflict rules ([§14](#14-several-exports-of-the-same-device)) |
| `tools/make-demo-data.js` | **generator for synthetic exports** in exactly this format; the best way to create test data without personal data |
| `docs/FORMAT.md` | short format notes plus atemAPNOE's own archive and backup formats |

**External sources** (used only as a cross-check; every statement above rests on the bytes):
- **OSCAR** (GPL), `oscar/SleepLib/loader_plugins/resmed_loader.cpp`: serial number from `SRN=`, noon-based day split, on/off times as minutes since noon, fix for corrupted start dates, event names of other ResMed devices. OSCAR does not explicitly support the Stellar; its mode and mask code tables belong to other models.
- EDF and EDF+ specifications (`edfplus.info`): header layout and TAL grammar.

---

## 16. Errata: mistakes to avoid

The initial analysis contained these errors; the audit corrected them. They are easy to repeat.

| Wrong assumption | Correct |
|---|---|
| "ResMed uses a non-standard EDF header layout" | The header is standard EDF/EDF+; `EDF`/`EDF+D` sits in the reserved field |
| Signal NR offset `256 + 288n + 8i` | `256 + 216n + 8i` |
| Session end = start + BRF records × 60 s (suggesting overlapping sessions) | Session end = `Recording ends` (EVE/BBB); the last waveform record is zero-padded and sessions do not overlap |
| SAD without an oximeter = 0 | −1 (`0xFFFF`); generally anything outside `[digMin, digMax]` means not recorded |
| EVE events are point events | apnoeas have a duration (10–18 s observed) |
| SCH epochs are UTC, so the time zone can be derived | epochs are device-local; `Time:a:b` is a clock change |
| `Pathology:A:B` means "A and B" | `Key:old:new`, so B is the current value |
| `#PAT` is a harmless number | it is a diagnosis code (health data) |
| Only `spO2*=255` is a STR sentinel | many channels hold out-of-range 0 in empty records; use the generic rule |
| STR label `numberOfMaskEvent` | stored truncated: `numberOfMaskEven`, `triggerRatioSpon` |
| Error log = variable lines | fixed 100-byte lines, space-padded, not monotonic |
| `usedMask` = mask used most that day | it is probably the setting when the record was written |
| AHI cannot be recomputed from events | `ahi = floor10((A+H) / (maskDuration/60))`, verified |
| Unit `l` for STR `mv*` | physically l/min (matches BBB `MinVol`) |
| BBB numbers have variable width | fixed width per key; parse as float anyway |
| A TAL always has `\x15` and duration 0 | the duration is optional; parse every TAL with the regex in [§5](#5-edf-annotation-files-tal) |

---

## 17. Open questions

| Topic | Status |
|---|---|
| EDF `.crc` algorithm (8 bytes) | unknown; extensive search found no match ([§4.4](#44-integrity)) |
| `operatingMode` / `#MOP` codes 0, 1, 3, 5 | unknown; only 2 (S/T) and 4 (iVAPS) were observed |
| `usedMask` code for pillows | unknown |
| `Cycle` 2 vs. 3 | both machine-ended; the difference is unproven (Ti max?) |
| `#PAT` codes other than 2 and 3 | unknown |
| Most other `.tgt` keys | meaning unknown; keep raw |
| Daylight saving | unknown whether the device changes its clock automatically |
| Other Stellar firmware / format generations | untested; check `#FGT` and warn on unknown generations |

Contributions should add verified mappings with the method of proof (e.g. an SCH old/new chain or a matching STR channel), never with real values.
