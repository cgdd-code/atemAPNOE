/* SPDX-License-Identifier: Unlicense
 * .tgt-Konfigurationsdateien ("#KEY Wert") und CRC32 (zlib/IEEE, uint32 LE in der 4-B-.crc).
 * Nur verifizierte Zuordnungen werden interpretiert. Alle anderen
 * Keys bleiben roh. Für Gesundheitsdaten (#PAT, #PHT) gilt kind = 'health'.
 */
(function (g) {
  'use strict';
  const RM = g.RM;

  let CRC_TABLE = null;
  function crc32(u8) {
    if (!CRC_TABLE) {
      CRC_TABLE = new Uint32Array(256);
      for (let i = 0; i < 256; i++) {
        let c = i;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
        CRC_TABLE[i] = c >>> 0;
      }
    }
    let c = 0xFFFFFFFF;
    for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function parse(text) {
    const map = {};
    const order = [];
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line.startsWith('#')) continue;
      const sp = line.indexOf(' ');
      const key = sp < 0 ? line.slice(1) : line.slice(1, sp);
      map[key] = sp < 0 ? '' : line.slice(sp + 1).trim();
      order.push(key);
    }
    return { map, order };
  }

  const MODE = { 2: 'S/T (Spontaneous/Timed)', 4: 'iVAPS' };          // nur 2 und 4 belegt
  const MASK = { 0: 'Nasal', 3: 'Full Face' };                         // PILLOW-Code unbekannt (OP-3)
  const PATH = { 2: 'Obstructive', 3: 'OHS' };                         // weitere Codes unbekannt

  const hex = v => parseInt(v, 16);
  const scaled = f => v => Math.round(hex(v) * f * 100) / 100;
  /** key → { label, unit, decode, kind } ; kind: 'setting' | 'health' | 'device' | 'text' */
  const MAPPING = {
    MOP: { label: 'Therapiemodus', decode: v => MODE[hex(v)] ?? `Code ${hex(v)} (?)` },
    MSK: { label: 'Maskentyp', decode: v => MASK[hex(v)] ?? `Code ${hex(v)} (?)` },
    PAT: { label: 'Pathologie (Diagnose)', decode: v => PATH[hex(v)] ?? `Code ${hex(v)} (?)`, kind: 'health' },
    IPP: { label: 'IPAP', unit: 'cmH₂O', decode: scaled(0.2) },
    EPP: { label: 'EPAP (PEEP)', unit: 'cmH₂O', decode: scaled(0.2) },
    MAP: { label: 'Min. EPAP (Auto-EPAP)', unit: 'cmH₂O', decode: scaled(0.2) },
    XAP: { label: 'Max. EPAP (Auto-EPAP)', unit: 'cmH₂O', decode: scaled(0.2) },
    AEE: { label: 'Auto-EPAP', decode: v => (hex(v) ? 'Ein' : 'Aus') },
    SPT: { label: 'Druckunterstützung', unit: 'cmH₂O', decode: scaled(0.2) },
    WPM: { label: 'PS min', unit: 'cmH₂O', decode: scaled(0.2) },
    WPA: { label: 'PS max', unit: 'cmH₂O', decode: scaled(0.2) },
    STP: { label: 'Startdruck (Rampe)', unit: 'cmH₂O', decode: scaled(0.2) },
    EPS: { label: 'Start-EPAP', unit: 'cmH₂O', decode: scaled(0.2) },
    IPC: { label: 'CPAP-Druck', unit: 'cmH₂O', decode: scaled(0.2) },
    HPA: { label: 'Hochdruck-Alarm', unit: 'cmH₂O', decode: v => hex(v) },
    ITN: { label: 'Ti min', unit: 's', decode: scaled(0.05) },
    ITX: { label: 'Ti max', unit: 's', decode: scaled(0.05) },
    ITT: { label: 'Ti', unit: 's', decode: scaled(0.05) },
    IBR: { label: 'iVAPS-Backup-Frequenz', unit: '/min', decode: v => hex(v) },
    WMV: { label: 'Ziel alveoläre Ventilation', unit: 'l/min', decode: scaled(0.1) },
    RST: { label: 'Anstiegszeit', unit: 'ms', decode: v => hex(v) },
    WFT: { label: 'Abfallzeit', unit: 'ms', decode: v => hex(v) },
    VTS: { label: 'Trigger-Empfindlichkeit', decode: v => hex(v) },
    VCS: { label: 'Cycle-Empfindlichkeit', decode: v => hex(v) },
    NVM: { label: 'Alarm unbelüftete Maske', decode: v => (hex(v) ? 'Ein' : 'Aus') },
    PHT: { label: 'Körpergröße', unit: 'cm', decode: v => hex(v), kind: 'health' },
    RTX: { label: 'Erinnerungstext', decode: v => v, kind: 'text' },
    WP1: { label: 'Name Programm 1', decode: v => v, kind: 'text' },
    WP2: { label: 'Name Programm 2', decode: v => v, kind: 'text' },
    FGT: { label: 'Format-Generation', decode: v => v, kind: 'device' },
    PNA: { label: 'Produkt', decode: v => v, kind: 'device' },
    SID: { label: 'Geräte-/Board-ID', decode: v => v, kind: 'device' },
    SRN: { label: 'Seriennummer', decode: v => v, kind: 'serial' },
    MID: { label: 'Maschinen-ID', decode: v => hex(v), kind: 'device' },
    VID: { label: 'Versions-ID', decode: v => parseInt(v, 10), kind: 'device' },
  };

  function interpret(map) {
    const out = [];
    for (const [key, raw] of Object.entries(map)) {
      const m = MAPPING[key];
      let value = null;
      if (m) { try { value = m.decode(raw); } catch { value = null; } }
      out.push({ key, raw, label: m?.label ?? null, unit: m?.unit ?? '', value, kind: m?.kind ?? (m ? 'setting' : 'unknown') });
    }
    return out;
  }

  RM.parser.tgt = { parse, crc32, interpret, MAPPING, MODE, MASK, PATH };
})(typeof globalThis !== 'undefined' ? globalThis : window);
