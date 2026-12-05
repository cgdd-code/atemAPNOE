/* SPDX-License-Identifier: Unlicense
 * Archivspeicher in IndexedDB (Datenbank "atemapnoe"). Stores:
 *   machines (key)  ·  imports (id, Index machineKey)  ·  blobs (sha)  ·  meta (k)
 * Blobs sind inhaltsadressiert (SHA-256): gleiche Dateien aus mehreren Importen liegen nur einmal vor.
 */
(function (g) {
  'use strict';
  const RM = g.RM;
  RM.archive = RM.archive || {};
  const DB_NAME = 'atemapnoe', DB_VERSION = 1;

  const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const done = tx => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('Transaktion abgebrochen')); });

  function createIdbStore() {
    let db = null;
    const tx = (stores, mode = 'readonly') => db.transaction(stores, mode);
    const all = (store, index, key) => { const s = tx(store).objectStore(store); return req(index ? s.index(index).getAll(key) : s.getAll()); };
    return {
      kind: 'indexeddb', persistent: true,
      async init() {
        if (!g.indexedDB) return false;
        try {
          db = await new Promise((res, rej) => {
            const r = g.indexedDB.open(DB_NAME, DB_VERSION);
            r.onupgradeneeded = () => {
              const d = r.result;
              if (!d.objectStoreNames.contains('machines')) d.createObjectStore('machines', { keyPath: 'key' });
              if (!d.objectStoreNames.contains('imports')) d.createObjectStore('imports', { keyPath: 'id' }).createIndex('machineKey', 'machineKey');
              if (!d.objectStoreNames.contains('blobs')) d.createObjectStore('blobs', { keyPath: 'sha' });
              if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta', { keyPath: 'k' });
            };
            r.onsuccess = () => res(r.result);
            r.onerror = () => rej(r.error);
            r.onblocked = () => rej(new Error('IndexedDB blockiert'));
          });
          // Probe: schreiben, lesen, löschen (manche Browser erlauben IndexedDB unter file:// nur scheinbar)
          const t = tx('meta', 'readwrite');
          t.objectStore('meta').put({ k: '__probe', v: Date.now() });
          await done(t);
          const v = await req(tx('meta').objectStore('meta').get('__probe'));
          if (!v) return false;
          const t2 = tx('meta', 'readwrite'); t2.objectStore('meta').delete('__probe'); await done(t2);
          return true;
        } catch (e) { console.warn('IndexedDB nicht verfügbar:', e); db = null; return false; }
      },
      async getMeta(k) { return (await req(tx('meta').objectStore('meta').get(k)))?.v; },
      async setMeta(k, v) { const t = tx('meta', 'readwrite'); t.objectStore('meta').put({ k, v }); await done(t); },
      async listMachines() { return all('machines'); },
      async getMachine(key) { return req(tx('machines').objectStore('machines').get(key)); },
      async putMachine(m) { const t = tx('machines', 'readwrite'); t.objectStore('machines').put(m); await done(t); },
      async listImports(machineKey) { return (await all('imports', 'machineKey', machineKey)).sort((a, b) => a.seq - b.seq); },
      async putImport(rec) { const t = tx('imports', 'readwrite'); t.objectStore('imports').put(rec); await done(t); },
      async missingBlobs(shas) {
        const s = tx('blobs').objectStore('blobs');
        const keys = await Promise.all(shas.map(k => req(s.getKey(k))));
        return shas.filter((_, i) => keys[i] === undefined);
      },
      async getBlob(sha) { return (await req(tx('blobs').objectStore('blobs').get(sha))) || null; },
      async blobSize(shas) {
        const s = tx('blobs').objectStore('blobs');
        const recs = await Promise.all(shas.map(k => req(s.get(k))));
        return recs.reduce((a, r) => a + (r?.stored || 0), 0);
      },
      async commit({ machine, importRec, newBlobs }) {
        const t = tx(['machines', 'imports', 'blobs'], 'readwrite');
        const bs = t.objectStore('blobs');
        for (const b of newBlobs) bs.put(b);
        t.objectStore('machines').put(machine);
        t.objectStore('imports').put(importRec);
        await done(t);
      },
      async deleteMachine(key) {
        const t = tx(['machines', 'imports', 'blobs'], 'readwrite');
        t.objectStore('machines').delete(key);
        const imps = await req(t.objectStore('imports').getAll());
        const keep = new Set();
        for (const i of imps) {
          if (i.machineKey === key) t.objectStore('imports').delete(i.id);
          else for (const f of i.files) keep.add(f.sha);
        }
        const shas = await req(t.objectStore('blobs').getAllKeys());
        for (const sha of shas) if (!keep.has(sha)) t.objectStore('blobs').delete(sha);
        await done(t);
      },
      async estimate() { try { return await g.navigator.storage.estimate(); } catch { return { usage: null, quota: null }; } },
    };
  }
  RM.archive.createIdbStore = createIdbStore;
})(typeof globalThis !== 'undefined' ? globalThis : window);
