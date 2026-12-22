// Run with: node --test scripts/
"use strict";
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const test = require("node:test");
const { sourceOf, readHeader, isSmallJpeg, fetchSource } = require("./waiting-pictures.js");

const part = (marker, body) => Buffer.concat([Buffer.from([0xff, marker, 0, body.length + 2]), body]);
const size = (width, height) => Buffer.from([8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 17, 0]);
const jpeg = ({ width = 300, height = 169, extra = [], data = 100, after = "" } = {}) =>
  Buffer.concat([Buffer.from([0xff, 0xd8]), ...extra, part(0xc0, size(width, height)), part(0xda, Buffer.alloc(6)), Buffer.alloc(data), Buffer.from([0xff, 0xd9]), Buffer.from(after)]);
const png = (width, height) => {
  const bytes = Buffer.alloc(40);
  bytes.write("\x89PNG\r\n\x1a\n\0\0\0\rIHDR", "latin1");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
};

test("an app without an icon is shown by its first screenshot", () => {
  const shot = { url: "https://example.org/1.png", sha256: "a".repeat(64) };
  assert.equal(sourceOf({ screenshots: [shot, {}] }), shot);
  assert.equal(sourceOf({ icon: {}, screenshots: [shot] }), null);
  assert.equal(sourceOf({}), null);
  assert.equal(sourceOf(undefined), null);
  assert.equal(sourceOf({ screenshots: [{ ...shot, sha256: "../../x" }] }), null);
});

test("only a plain, whole, small JPEG is taken from the job that decodes", () => {
  assert.deepEqual(readHeader(jpeg()), { type: "image/jpeg", width: 300, height: 169 });
  assert.equal(isSmallJpeg(jpeg()), true);
  const bad = {
    png: png(300, 169),
    empty: Buffer.alloc(0),
    wide: jpeg({ width: 301 }),
    flat: jpeg({ height: 0 }),
    heavy: jpeg({ data: 17000 }),
    comment: jpeg({ extra: [part(0xfe, Buffer.from("hello"))] }),
    exif: jpeg({ extra: [part(0xe1, Buffer.from("Exif"))] }),
    "more behind it": jpeg({ after: "<script>" }),
    cut: jpeg().subarray(0, 60),
    "a length past the end": Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xff, 0, 0])
  };
  for (const [name, bytes] of Object.entries(bad)) assert.equal(isSmallJpeg(bytes), false, name);
});

test("a screenshot is checked before anything decodes it", async () => {
  const get = (bytes, sha256 = createHash("sha256").update(bytes).digest("hex"), status = 200) =>
    fetchSource({ url: "https://example.org/1.png", sha256 }, async () => new Response(bytes, { status }));
  assert.deepEqual(await get(png(1920, 1080)), png(1920, 1080));
  // What these bytes are never changes: no second try.
  for (const bytes of [png(30000, 30000), png(0, 10), Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), Buffer.from("<!doctype html>")]) {
    await assert.rejects(get(bytes), { final: true });
  }
  await assert.rejects(get(png(10, 10), "0".repeat(64)), (error) => /not the file/.test(error.message) && !error.final);
  await assert.rejects(get(Buffer.alloc(1024 * 1024 + 1)), /more than 1 MiB/);
  await assert.rejects(get(png(10, 10), undefined, 404), /answered 404/);
});
