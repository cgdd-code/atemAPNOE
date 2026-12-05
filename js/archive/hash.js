/* SPDX-License-Identifier: Unlicense
 * Hilfsfunktionen für das Archiv: SHA-256 (WebCrypto), gzip über Compression Streams (falls vorhanden).
 * Läuft im Browser und in Node (globalThis.crypto, CompressionStream, Response).
 */
(function (g) {
  'use strict';
  const RM = g.RM;
  RM.archive = RM.archive || {};

  const hexOf = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

  /** SHA-256 als Hex-String; Eingabe ArrayBuffer, Uint8Array oder String */
  async function sha256(data) {
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data instanceof ArrayBuffer ? new Uint8Array(data) : data;
    return hexOf(await g.crypto.subtle.digest('SHA-256', bytes));
  }

  const canGzip = () => typeof g.CompressionStream === 'function' && typeof g.Response === 'function';
  async function gzip(blob) { return new g.Response(blob.stream().pipeThrough(new g.CompressionStream('gzip'))).blob(); }
  async function gunzip(blob) { return new g.Response(blob.stream().pipeThrough(new g.DecompressionStream('gzip'))).blob(); }

  Object.assign(RM.archive, { sha256, canGzip, gzip, gunzip });
})(typeof globalThis !== 'undefined' ? globalThis : window);
