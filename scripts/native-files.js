// Lists the native files of an unpacked package, by what is in them and not by their names. One
// line each, "dotnet", "windows" or "elf", a tab and the path inside the folder:
//   node scripts/native-files.js DIR [KIND]     (with KIND only the paths of that kind)
"use strict";
const fs = require("node:fs");
const path = require("node:path");

/** "elf", "dotnet", "windows" (a PE file without .NET code) or null. */
function kindOf(file) {
  const handle = fs.openSync(file, "r");
  try {
    const head = Buffer.alloc(4096);
    const size = fs.readSync(handle, head, 0, head.length, 0);
    if (size >= 4 && head.readUInt32BE(0) === 0x7f454c46) return "elf";
    if (size < 64 || head.toString("latin1", 0, 2) !== "MZ") return null;
    const pe = head.readUInt32LE(0x3c);
    const header = Buffer.alloc(24 + 112 + 15 * 8);
    if (fs.readSync(handle, header, 0, header.length, pe) < 26 || header.toString("latin1", 0, 4) !== "PE\0\0") return "windows";
    // The 15th directory of the optional header is .NET's; it begins at 96 (PE32) or 112 (PE32+).
    const directories = 24 + (header.readUInt16LE(24) === 0x20b ? 112 : 96);
    return header.readUInt32LE(directories + 14 * 8) ? "dotnet" : "windows";
  } finally {
    fs.closeSync(handle);
  }
}

function nativeFiles(dir) {
  return fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)))
    .sort()
    .map((file) => ({ file, kind: kindOf(path.join(dir, file)) }))
    .filter(({ kind }) => kind);
}

module.exports = { kindOf, nativeFiles };

if (require.main === module) {
  const [dir, wanted] = process.argv.slice(2);
  for (const { file, kind } of nativeFiles(dir)) {
    // The paths go into lines of text: one with a line break or a tab cannot be told apart.
    if (/[\n\t]/.test(file)) throw new Error(`A native file has a line break in its name: ${JSON.stringify(file)}`);
    if (!wanted) console.log(`${kind}\t${file}`);
    else if (kind === wanted) console.log(file);
  }
}
