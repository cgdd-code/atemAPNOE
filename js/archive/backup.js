/* SPDX-License-Identifier: Unlicense
 * Sicherungsdatei *.atemapnoe = ZIP-Archiv (Methode „stored“, mit jedem Entpacker lesbar):
 *   manifest.json        Format, App-Version, Gerät, alle Importe (Fingerabdrücke, Auflösungen)
 *   files/<sha256>       die unveränderten Rohdateien
 * Wiederherstellen mischt die Importe über dieselbe Vergleichslogik in das vorhandene Archiv ein.
 */
(function (g) {
  'use strict';
  const RM = g.RM;
  const A = RM.archive = RM.archive || {};
  const FORMAT = 'atemapnoe-backup';
  const enc = new TextEncoder();

  // ------------------------------------------------------------------ ZIP schreiben
  function dosTime(d) {
    return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
  }
  /** files: [{ name, data: Blob|Uint8Array }] → Blob */
  async function zip(files, now = new Date()) {
    const parts = [], central = [];
    let offset = 0;
    const { time, date } = dosTime(now);
    for (const f of files) {
      const bytes = ArrayBuffer.isView(f.data) ? new Uint8Array(f.data.buffer, f.data.byteOffset, f.data.byteLength) : new Uint8Array(await f.data.arrayBuffer());
      const name = enc.encode(f.name);
      const crc = RM.parser.tgt.crc32(bytes) >>> 0;
      if (offset + bytes.length > 0xfffffffe) throw new Error('Sicherung größer als 4 GB wird nicht unterstützt');
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
      lh.setUint16(10, time, true); lh.setUint16(12, date, true); lh.setUint32(14, crc, true);
      lh.setUint32(18, bytes.length, true); lh.setUint32(22, bytes.length, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), name, bytes);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
      ch.setUint16(12, time, true); ch.setUint16(14, date, true); ch.setUint32(16, crc, true); ch.setUint32(20, bytes.length, true); ch.setUint32(24, bytes.length, true);
      ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), name);
      offset += 30 + name.length + bytes.length;
    }
    const cdSize = central.reduce((a, p) => a + p.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
    return new g.Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
  }

  // ------------------------------------------------------------------ ZIP lesen
  /** blob → Map(name → { size, read(): Promise<Blob> }) */
  async function unzip(blob) {
    const tailLen = Math.min(blob.size, 65557);
    const tail = new DataView(await blob.slice(blob.size - tailLen).arrayBuffer());
    let eocd = -1;
    for (let i = tailLen - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('Keine gültige Sicherungsdatei (ZIP-Verzeichnis fehlt)');
    const n = tail.getUint16(eocd + 10, true), cdSize = tail.getUint32(eocd + 12, true), cdOff = tail.getUint32(eocd + 16, true);
    const cd = new DataView(await blob.slice(cdOff, cdOff + cdSize).arrayBuffer());
    const dec = new TextDecoder();
    const out = new Map();
    let p = 0;
    for (let k = 0; k < n; k++) {
      if (cd.getUint32(p, true) !== 0x02014b50) throw new Error('ZIP-Verzeichnis beschädigt');
      const method = cd.getUint16(p + 10, true), csize = cd.getUint32(p + 20, true), size = cd.getUint32(p + 24, true);
      const nl = cd.getUint16(p + 28, true), el = cd.getUint16(p + 30, true), cl = cd.getUint16(p + 32, true), lo = cd.getUint32(p + 42, true);
      const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nl));
      out.set(name, {
        size,
        async read() {
          const lh = new DataView(await blob.slice(lo, lo + 30).arrayBuffer());
          const start = lo + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
          const data = blob.slice(start, start + csize);
          if (method === 0) return data;
          if (method === 8 && typeof g.DecompressionStream === 'function') return new g.Response(data.stream().pipeThrough(new g.DecompressionStream('deflate-raw'))).blob();
          throw new Error(`ZIP-Methode ${method} wird nicht unterstützt`);
        },
      });
      p += 46 + nl + el + cl;
    }
    return out;
  }

  // ------------------------------------------------------------------ Sicherung eines Geräts
  async function backup(machineKey) {
    const store = A.getStore();
    const machine = await store.getMachine(machineKey);
    const imports = await store.listImports(machineKey);
    const manifest = { format: FORMAT, formatVersion: 1, createdAt: new Date().toISOString(), app: { name: RM.APP.name, version: RM.APP.version, repository: RM.APP.repo }, machine, imports };
    const files = [{ name: 'manifest.json', data: enc.encode(JSON.stringify(manifest)) }];
    for (const sha of [...new Set(imports.flatMap(i => i.files.map(f => f.sha)))]) {
      const r = await store.getBlob(sha);
      if (!r) throw new Error(`Archivdatei ${sha.slice(0, 12)} fehlt`);
      files.push({ name: `files/${sha}`, data: r.gz ? await A.gunzip(r.blob) : r.blob });
    }
    files.push({ name: 'README.txt', data: enc.encode(
      `${RM.APP.name} ${RM.APP.version} – ${RM.APP.repo}\r\n\r\nBackup of one device archive. CONTAINS HEALTH DATA AND THE DEVICE SERIAL NUMBER.\r\n`
      + 'Sicherung eines Geräte-Archivs. ENTHÄLT GESUNDHEITSDATEN UND DIE SERIENNUMMER DES GERÄTS.\r\n') });
    const blob = await zip(files);
    await A.markBackup(machineKey);
    return { blob, machine, files: files.length };
  }

  /** Sicherung einlesen und Import für Import einmischen. Widersprüche: Archivstand bleibt (umkehrbar). */
  async function restore(blob) {
    const z = await unzip(blob);
    const mf = z.get('manifest.json');
    if (!mf) throw new Error('Keine atemAPNOE-Sicherung (manifest.json fehlt)');
    const manifest = JSON.parse(await (await mf.read()).text());
    if (manifest.format !== FORMAT) throw new Error('Unbekanntes Sicherungsformat');
    const store = A.getStore();
    const res = { machine: manifest.machine, added: 0, skipped: 0, conflicts: 0, blocked: 0 };
    const blobSource = async sha => {
      const e = z.get(`files/${sha}`);
      if (!e) return null;
      const b = await e.read();
      if ((await A.sha256(await b.arrayBuffer())) !== sha) throw new Error(`Prüfsumme stimmt nicht: ${sha.slice(0, 12)}`);
      return b;
    };
    for (const imp of [...manifest.imports].sort((a, b) => a.seq - b.seq)) {
      const key = manifest.machine.key;
      const machine = await store.getMachine(key);
      const st = machine ? A.fold(await store.listImports(key)) : null;
      const report = A.compare(st, imp.fp);
      if (report.verdict === 'blocked') { res.blocked++; continue; }
      if (report.verdict === 'duplicate') { res.skipped++; continue; }
      const decisions = {};
      for (const c of report.days.conflict) decisions[`day:${c.key}`] = imp.decisions?.[`day:${c.key}`] || 'keep';
      for (const c of report.sessions.conflict) decisions[`session:${c.key}`] = imp.decisions?.[`session:${c.key}`] || 'keep';
      res.conflicts += report.days.conflict.length + report.sessions.conflict.length;
      await A.commit({ entries: [], fp: imp.fp, key, machine: machine || { ...manifest.machine }, report, sourceName: imp.sourceName }, decisions,
        { importedAt: imp.importedAt, blobSource });
      res.added++;
    }
    return res;
  }

  Object.assign(A, { zip, unzip, backup, restore, BACKUP_FORMAT: FORMAT });
})(typeof globalThis !== 'undefined' ? globalThis : window);
