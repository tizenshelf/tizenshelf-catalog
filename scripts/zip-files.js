// Reads the files of a ZIP archive that is in memory, without running a tool on it: virustotal.js has
// a key in its environment and the archive comes from a stranger.
"use strict";
const zlib = require("node:zlib");

// Larger than any app for a TV; a small archive that unpacks to more is an attack on this job.
const MAX_TOTAL = 1024 * 1024 * 1024;

/** @returns {Generator<{ name: string, bytes: Buffer }>} throws on an archive that it cannot read whole */
function* zipFiles(zip, maxTotal = MAX_TOTAL) {
  const end = zip.lastIndexOf(Buffer.from("PK\x05\x06", "latin1"));
  if (end < 0 || end + 22 > zip.length) throw new Error("not a ZIP archive");
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  let left = maxTotal;
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error("the archive's list of files is damaged");
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const local = zip.readUInt32LE(at + 42);
    const name = zip.toString("utf8", at + 46, at + 46 + nameLength);
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    if (name.endsWith("/")) continue;
    if (zip.readUInt32LE(local) !== 0x04034b50) throw new Error("a file of the archive is damaged");
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const packed = zip.subarray(start, start + size);
    if (packed.length !== size || (method !== 0 && method !== 8)) throw new Error("a file of the archive cannot be read");
    const bytes = method === 0 ? packed : zlib.inflateRawSync(packed, { maxOutputLength: Math.max(left, 1) });
    left -= bytes.length;
    if (left < 0) throw new Error("the archive unpacks to too much");
    yield { name, bytes };
  }
}

module.exports = { zipFiles };
