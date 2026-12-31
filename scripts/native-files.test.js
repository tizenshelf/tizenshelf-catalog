// Run with: node --test scripts/
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { nativeFiles } = require("./native-files.js");

/** The start of a PE file; `dotnet` fills the place of its .NET directory. */
function pe({ dotnet, plus }) {
  const bytes = Buffer.alloc(512);
  bytes.write("MZ");
  bytes.writeUInt32LE(0x80, 0x3c);
  bytes.write("PE\0\0", 0x80);
  bytes.writeUInt16LE(plus ? 0x20b : 0x10b, 0x80 + 24);
  if (dotnet) bytes.writeUInt32LE(0x2008, 0x80 + 24 + (plus ? 112 : 96) + 14 * 8);
  return bytes;
}

test("native files are known by what is in them, not by their names", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "native-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const files = {
    "bin/App.dll": pe({ dotnet: true }),
    "bin/Big.dll": pe({ dotnet: true, plus: true }),
    "bin/Windows.dll": pe({ dotnet: false }),
    "lib/liba.so": Buffer.from("\x7fELF and more", "latin1"),
    "res/data.bin": Buffer.from("\x7fELF", "latin1"),
    "res/short.dll": Buffer.from("MZ"),
    "res/page.html": Buffer.from("<p>MZ</p>"),
    "res/empty": Buffer.alloc(0)
  };
  for (const [name, bytes] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), bytes);
  }
  assert.deepEqual(nativeFiles(dir), [
    { file: "bin/App.dll", kind: "dotnet" },
    { file: "bin/Big.dll", kind: "dotnet" },
    { file: "bin/Windows.dll", kind: "windows" },
    { file: "lib/liba.so", kind: "elf" },
    { file: "res/data.bin", kind: "elf" }
  ]);
});
