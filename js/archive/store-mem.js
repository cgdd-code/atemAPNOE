/* SPDX-License-Identifier: Unlicense
 * Archivspeicher im Arbeitsspeicher – gleiche Schnittstelle wie store-idb.js.
 * Für Tests (Node) und als Rückfall, wenn IndexedDB im Browser nicht verfügbar ist (dann ohne Dauerhaftigkeit).
 */
(function (g) {
  'use strict';
  const RM = g.RM;
  RM.archive = RM.archive || {};

  function createMemStore() {
    const machines = new Map(), imports = new Map(), blobs = new Map(), meta = new Map();
    const clone = o => (o == null ? o : JSON.parse(JSON.stringify(o)));
    return {
      kind: 'memory', persistent: false,
      async init() { return true; },
      async getMeta(k) { return clone(meta.get(k)); },
      async setMeta(k, v) { meta.set(k, clone(v)); },
      async listMachines() { return [...machines.values()].map(clone); },
      async getMachine(key) { return clone(machines.get(key)); },
      async putMachine(m) { machines.set(m.key, clone(m)); },
      async listImports(machineKey) { return [...imports.values()].filter(i => i.machineKey === machineKey).map(clone).sort((a, b) => a.seq - b.seq); },
      async putImport(rec) { imports.set(rec.id, clone(rec)); },
      async missingBlobs(shas) { return shas.filter(s => !blobs.has(s)); },
      async getBlob(sha) { return blobs.get(sha) || null; },
      async blobSize(shas) { return shas.reduce((a, s) => a + (blobs.get(s)?.stored || 0), 0); },
      /** atomar: Gerät, Import und neue Blobs gemeinsam */
      async commit({ machine, importRec, newBlobs }) {
        for (const b of newBlobs) if (!blobs.has(b.sha)) blobs.set(b.sha, b);
        machines.set(machine.key, clone(machine));
        imports.set(importRec.id, clone(importRec));
      },
      async deleteMachine(key) {
        machines.delete(key);
        for (const [id, i] of imports) if (i.machineKey === key) imports.delete(id);
        const used = new Set([...imports.values()].flatMap(i => i.files.map(f => f.sha)));
        for (const sha of [...blobs.keys()]) if (!used.has(sha)) blobs.delete(sha);
      },
      async estimate() { let n = 0; for (const b of blobs.values()) n += b.stored || 0; return { usage: n, quota: null }; },
    };
  }
  RM.archive.createMemStore = createMemStore;
})(typeof globalThis !== 'undefined' ? globalThis : window);
