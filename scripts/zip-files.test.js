// Run with: node --test scripts/
"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { zipFiles } = require("./zip-files.js");

// Made with zip: "folder/" and the packed file "folder/a.txt" of 200 letters "a".
const ZIP = Buffer.from(
  "UEsDBAoAAAAAAHBon10AAAAAAAAAAAAAAAAHAAAAZm9sZGVyL1BLAwQUAAAACABwaJ9dWPCaWQYAAADIAAAADAAAAGZvbGRlci9hLnR4dEtMHB4AAFBLAQIeAwoAAAAAAHBon10AAAAAAAAAAAAAAAAHAAAAAAAAAAAAEADtQQAAAABmb2xkZXIvUEsBAh4DFAAAAAgAcGifXVjwmlkGAAAAyAAAAAwAAAAAAAAAAQAAAKSBJQAAAGZvbGRlci9hLnR4dFBLBQYAAAAAAgACAG8AAABVAAAAAAA=",
  "base64"
);

test("a packed file comes out whole", () => {
  const files = [...zipFiles(ZIP)];
  assert.deepEqual(files.map(({ name, bytes }) => [name, bytes.toString()]), [["folder/a.txt", "a".repeat(200)]]);
});

test("an archive that is cut, damaged or unpacks to too much is an error, never an empty one", () => {
  assert.throws(() => [...zipFiles(ZIP.subarray(0, 60))], /not a ZIP/);
  const damaged = Buffer.from(ZIP);
  damaged.writeUInt32LE(0, damaged.readUInt32LE(damaged.length - 6));
  assert.throws(() => [...zipFiles(damaged)], /list of files is damaged/);
  assert.throws(() => [...zipFiles(ZIP, 199)]);
});
