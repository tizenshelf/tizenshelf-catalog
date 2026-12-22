// The small pictures of the list of waiting apps (waiting-list.js): an app without an icon gets its
// first screenshot, at most 300 pixels on a side. The screenshots are strangers' files. So they are
// decoded in a job that cannot write, each one alone in scripts/jail.sh and without a network
// (shrink, below); and the job that writes believes nothing of the result (isSmallJpeg).
"use strict";

const { createHash } = require("node:crypto");

const SIDE = 300;
const MAX_SMALL_BYTES = 16 * 1024;
// Under this, a small picture is one colour with a line of text: the store's letters say more.
const MIN_SMALL_BYTES = 2100;
const MAX_SOURCE_BYTES = 1024 * 1024;
const MAX_SOURCE_SIDE = 4096;

/** The screenshot that stands for an app without an icon, or null. */
function sourceOf(entry) {
  const shot = entry?.icon ? null : entry?.screenshots?.[0];
  return shot && /^[0-9a-f]{64}$/.test(shot.sha256) && /^https:\/\//.test(shot.url) ? shot : null;
}

/** The parts of a JPEG up to its picture data, as [marker, offset, length], or null. */
function jpegParts(bytes) {
  if (bytes.length < 4 || bytes.readUInt16BE(0) !== 0xffd8) return null;
  const parts = [];
  for (let at = 2; at + 4 <= bytes.length; ) {
    const length = bytes.readUInt16BE(at + 2);
    if (bytes[at] !== 0xff || length < 2 || at + 2 + length > bytes.length) return null;
    parts.push([bytes[at + 1], at, length]);
    if (bytes[at + 1] === 0xda) return parts;
    at += 2 + length;
  }
  return null;
}

/** The type and pixel size that a PNG or JPEG gives in its header, or null for any other file. */
function readHeader(bytes) {
  if (bytes.length > 24 && bytes.toString("latin1", 0, 16) === "\x89PNG\r\n\x1a\n\0\0\0\rIHDR") {
    return { type: "image/png", width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  const frame = jpegParts(bytes)?.find(([marker, , length]) => marker >= 0xc0 && marker <= 0xc2 && length >= 8);
  return frame ? { type: "image/jpeg", height: bytes.readUInt16BE(frame[1] + 5), width: bytes.readUInt16BE(frame[1] + 7) } : null;
}

/** Whether a side is one that is safe to decode. */
const within = (header, side) => header !== null && [header.width, header.height].every((n) => n > 0 && n <= side);

/** Whether the bytes are a plain small JPEG, as shrink makes it: no text, no profile, nothing after it. */
function isSmallJpeg(bytes) {
  // JFIF, quantization, baseline frame, Huffman tables, scan
  const plain = new Set([0xe0, 0xdb, 0xc0, 0xc4, 0xda]);
  return (
    bytes.length <= MAX_SMALL_BYTES &&
    Boolean(jpegParts(bytes)?.every(([marker]) => plain.has(marker))) &&
    within(readHeader(bytes), SIDE) &&
    bytes.indexOf(Buffer.from([0xff, 0xd9])) === bytes.length - 2
  );
}

/**
 * The bytes of a screenshot, checked against its entry. An error with `final` is about the bytes
 * themselves, which never change; any other can be gone at the next try.
 */
async function fetchSource({ url, sha256 }, fetchFile = fetch) {
  const response = await fetchFile(url, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`the address answered ${response.status}`);
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > MAX_SOURCE_BYTES) throw new Error("it has more than 1 MiB");
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  if (createHash("sha256").update(bytes).digest("hex") !== sha256) throw new Error("it is not the file that the entry names");
  if (!within(readHeader(bytes), MAX_SOURCE_SIDE)) {
    throw Object.assign(new Error("it is not a PNG or JPEG of at most 4096 pixels a side"), { final: true });
  }
  return bytes;
}

/** The JPEG without the colour profile that Chromium adds: a canvas is sRGB, which is what no profile means. */
function withoutProfile(bytes) {
  const profile = jpegParts(bytes)?.find(([marker]) => marker === 0xe2);
  if (!profile) return bytes;
  const [, at, length] = profile;
  return Buffer.concat([bytes.subarray(0, at), bytes.subarray(at + 2 + length)]);
}

/* node:coverage disable */
/** Runs in the page: draws the picture small and gives it back as a JPEG. */
async function draw({ data, type, side, limit }) {
  const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
  const image = await createImageBitmap(new Blob([bytes], { type }));
  const scale = Math.min(1, side / image.width, side / image.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext("2d");
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.8, 0.65, 0.5, 0.3]) {
    const small = canvas.toDataURL("image/jpeg", quality).split(",")[1];
    if ((small.length * 3) / 4 <= limit) return small;
  }
  throw new Error("too large");
}

/**
 * node waiting-pictures.js FILE: prints the small JPEG as base64. TOOLS is a tizenshelf checkout with
 * its dependencies (playwright-core). Exit 3: this picture cannot be drawn. Exit 1: the browser did
 * not start, which says nothing about the picture.
 */
async function shrink(path) {
  const bytes = require("node:fs").readFileSync(path);
  const { chromium } = require(`${process.env.TOOLS}/node_modules/playwright-core`);
  const browser = await chromium.launch();
  const page = await browser.newPage();
  try {
    const { type } = readHeader(bytes);
    const small = await page.evaluate(draw, { data: bytes.toString("base64"), type, side: SIDE, limit: MAX_SMALL_BYTES });
    const jpeg = withoutProfile(Buffer.from(small, "base64"));
    if (jpeg.length < MIN_SMALL_BYTES) throw new Error("nearly empty");
    process.stdout.write(jpeg.toString("base64"));
  } catch (error) {
    console.error(String(error.message).split("\n")[0].slice(0, 200));
    process.exitCode = 3;
  }
  await browser.close();
}

if (require.main === module) shrink(process.argv[2]);
/* node:coverage enable */

module.exports = { sourceOf, readHeader, isSmallJpeg, fetchSource };
