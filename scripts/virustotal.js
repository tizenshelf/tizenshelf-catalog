// Asks VirusTotal what it knows about each package, by its SHA-256. A package VirusTotal has not
// seen is fetched from its public address, checked against the pinned hash, uploaded, and its
// analysis is awaited for about 30 minutes; one that is still not analysed then is "not known",
// never clean. An engine may not open a native app's package (.tpk), so its programs and libraries
// (.dll, .so) are asked about one by one in the same way. report.yml runs it from the default
// branch in a job of its own, the only place the VT_API_KEY secret goes. Without the key it says
// "VirusTotal: not configured" and nothing else changes.
//
// The free key allows 4 requests a minute and 500 a day. A web app takes one request when VirusTotal
// knows it, else about 4. A native app with n files of its own takes 1 + n when all are known; when
// none is, 2 + 2n for the questions and uploads (one more for each file over 32 MB) and at most 4
// a minute while it waits. One run asks about 40 such files at most and so sends about 250 at most:
// two of the worst kind fit in a day.
"use strict";

const crypto = require("crypto");
const { zipFiles } = require("./zip-files.js");

const API = "https://www.virustotal.com/api/v3/";
const ID = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const HASH = /^[0-9a-f]{64}$/;
const STATS = ["malicious", "suspicious", "undetected", "harmless"];
const STATUSES = ["clean", "detected", "unknown", "error"];
// Why a file has no analysis, in the card's words.
const REASONS = {
  "too-large": "too large for VirusTotal, which takes 650 MB at most",
  "not-fetched": "not known to VirusTotal, and not uploaded",
  "not-finished": "uploaded, but not analysed within 30 minutes",
  "too-many": "not asked about: the package has too many files"
};
// The public API answers four requests a minute; a 429, a 5xx or a network error waits for the
// next minute, three tries in all.
const PER_MINUTE = 4;
const TRIES = 3;
const WAIT_MS = 61000;
// The analyses of one run's uploads are awaited together, for 30 minutes.
const ANALYSIS_MS = 30 * 61000;
// The largest file the plain upload takes, and the largest one VirusTotal takes at all
// (docs.virustotal.com/reference/files-upload-url).
const PLAIN_UPLOAD = 32 * 1024 * 1024;
const MAX_UPLOAD = 650 * 1024 * 1024;
// Files inside packages that one run asks about: more would not end within the job's time.
const MAX_FILES = 40;

/** The engine counts of one report, as numbers; anything else is zero. */
function statsOf(body) {
  const stats = body && body.data && body.data.attributes && body.data.attributes.last_analysis_stats;
  const out = {};
  for (const key of STATS) out[key] = Number.isInteger(stats && stats[key]) && stats[key] >= 0 ? stats[key] : 0;
  return out;
}

/** Clean needs an engine that answered: without one there is no analysis, so it is not known. */
function verdict(stats) {
  if (stats.malicious + stats.suspicious > 0) return "detected";
  return stats.undetected + stats.harmless > 0 ? "clean" : "unknown";
}

/** Waits until a request more is within the four that VirusTotal answers in a minute. */
async function paced(io) {
  const recent = io.requests.filter((time) => io.now() - time < WAIT_MS);
  if (recent.length >= PER_MINUTE) await io.sleep(recent[recent.length - PER_MINUTE] + WAIT_MS - io.now());
  io.requests = [...recent, io.now()];
}

/**
 * One call to VirusTotal with the key. A refusal, a server error or a lost connection waits for the
 * next minute and tries again, three tries in all.
 * @returns {Promise<{ status: number, body?: object } | null>} null when it never got an answer
 */
async function call(url, io, init = {}, tries = TRIES) {
  await paced(io);
  let res;
  try {
    res = await io.fetch(url, { ...init, headers: { "x-apikey": io.apiKey, accept: "application/json" } });
  } catch {
    res = null;
  }
  if ((!res || res.status === 429 || res.status >= 500) && tries > 1) {
    await io.sleep(WAIT_MS);
    return call(url, io, init, tries - 1);
  }
  if (!res) return null;
  if (res.status !== 200) return { status: res.status };
  try {
    return { status: 200, body: await res.json() };
  } catch {
    return null;
  }
}

/**
 * @param {string} hash
 * @returns {Promise<{ status: "clean" | "detected" | "unknown" | "error", stats?: object }>}
 */
async function lookup(hash, io) {
  const res = await call(API + "files/" + hash, io);
  if (res && res.status === 404) return { status: "unknown" };
  if (!res || !res.body) return { status: "error" };
  const stats = statsOf(res.body);
  return { status: verdict(stats), stats };
}

/** The package from its public address, asked for without the key; null unless it has exactly the pinned hash. */
async function download(hash, url, io) {
  if (!/^https:\/\/[^\s]+$/.test(url || "")) return null;
  try {
    const res = await io.fetch(url, {});
    if (res.status !== 200) return null;
    const bytes = Buffer.from(await res.arrayBuffer());
    return crypto.createHash("sha256").update(bytes).digest("hex") === hash ? bytes : null;
  } catch {
    return null;
  }
}

/** Uploads one file; the id of its analysis, or null. */
async function upload(bytes, hash, io) {
  const form = new FormData();
  form.append("file", new Blob([bytes]), hash);
  const init = { method: "POST", body: form };
  let posted = null;
  if (bytes.length <= PLAIN_UPLOAD) {
    posted = await call(API + "files", io, init);
  } else {
    // A larger file goes to an address of its own, which is good for one try.
    for (let attempt = 1; attempt <= TRIES && !(posted && posted.body); attempt++) {
      const answer = await call(API + "files/upload_url", io);
      const address = answer && answer.body && answer.body.data;
      // The key goes along, so only to VirusTotal.
      if (typeof address !== "string" || !/^https:\/\/([a-z0-9-]+\.)*virustotal\.com\//.test(address)) return null;
      posted = await call(address, io, init, 1);
    }
  }
  const id = posted && posted.body && posted.body.data && posted.body.data.id;
  return typeof id === "string" && /^[A-Za-z0-9=_-]{1,200}$/.test(id) ? id : null;
}

/** Asks about one file and uploads it when VirusTotal has no analysis; `result` gets the answer or is left waiting. */
async function ask(result, bytes, waiting, io) {
  const known = await lookup(result.hash, io);
  Object.assign(result, known);
  if (known.status !== "unknown") return;
  delete result.stats;
  if (typeof bytes === "function") bytes = await bytes();
  if (!bytes) result.reason = "not-fetched";
  else if (bytes.length > io.maxUpload) result.reason = "too-large";
  else {
    const analysis = await upload(bytes, result.hash, io);
    if (!analysis) result.status = "error";
    else waiting.push({ result: Object.assign(result, { uploaded: true, reason: "not-finished" }), analysis });
  }
}

/** Waits for the analyses of what was uploaded, one after the other, until the time is over. */
async function awaitAnalyses(waiting, io) {
  const end = io.now() + ANALYSIS_MS;
  if (waiting.length) await io.sleep(WAIT_MS);
  for (const { result, analysis } of waiting) {
    while (io.now() <= end) {
      const res = await call(API + "analyses/" + analysis, io);
      const file = res && res.body && res.body.meta && res.body.meta.file_info;
      if (!file || file.sha256 !== result.hash) {
        result.status = "error";
        delete result.reason;
        break;
      }
      const attributes = (res.body.data && res.body.data.attributes) || {};
      const stats = statsOf({ data: { attributes: { last_analysis_stats: attributes.stats } } });
      if (attributes.status === "completed" && verdict(stats) !== "unknown") {
        Object.assign(result, { status: verdict(stats), stats });
        delete result.reason;
        break;
      }
      await io.sleep(WAIT_MS);
    }
  }
}

/** A program or a library, by its first bytes: Windows and .NET (MZ) or Linux (ELF). */
function isProgram(bytes) {
  return bytes.toString("latin1", 0, 2) === "MZ" || bytes.toString("latin1", 0, 4) === "\x7fELF";
}

/** The text of a stranger's file name, as the card can show it. */
const shown = (name) => String(name).replace(/[^\w./ +-]/g, "?").slice(0, 120);

/**
 * @param {Record<string, string>} hashes entry id to package SHA-256
 * @param {{ apiKey: string | undefined, fetch: Function, sleep: (ms: number) => Promise<void>, now: () => number }} io
 * @param {Record<string, string>} urls entry id to the package's public address, for an upload
 * @param {string[]} native the ids whose package is a native app: its files are asked about too
 * @returns {Promise<{ status: string, results: object[] }>} status: not-configured, clean, detected, unknown or error
 */
async function lookupAll(hashes, io, urls = {}, native = []) {
  if (!io.apiKey) return { status: "not-configured", results: [] };
  io = { maxUpload: MAX_UPLOAD, ...io, requests: [] };
  const results = [];
  const waiting = [];
  let files = 0;
  for (const [id, hash] of Object.entries(hashes)) {
    if (!ID.test(id) || !HASH.test(hash)) {
      results.push({ id: ID.test(id) ? id : "?", hash: "", status: "error" });
      continue;
    }
    const result = { id, hash };
    results.push(result);
    let bytes;
    const fetched = async () => (bytes === undefined ? (bytes = await download(hash, urls[id], io)) : bytes);
    await ask(result, fetched, waiting, io);
    if (!native.includes(id)) continue;
    result.files = [];
    try {
      if (!(await fetched())) throw new Error("not fetched");
      const seen = new Set();
      for (const file of zipFiles(bytes)) {
        if (!isProgram(file.bytes)) continue;
        const own = crypto.createHash("sha256").update(file.bytes).digest("hex");
        if (seen.has(own)) continue;
        seen.add(own);
        const inside = { name: shown(file.name), hash: own };
        if (files === MAX_FILES) {
          result.files.push({ name: "and more", hash: "", status: "unknown", reason: "too-many" });
          break;
        }
        files++;
        result.files.push(inside);
        await ask(inside, file.bytes, waiting, io);
      }
    } catch {
      result.files.push({ name: "the files in the package", hash: "", status: "error" });
    }
  }
  await awaitAnalyses(waiting, io);
  const all = results.flatMap((result) => [result, ...(result.files || [])]);
  const any = (status) => all.some((result) => result.status === status);
  // A file VirusTotal never saw says nothing about it: "unknown", which a person answers.
  const status = any("detected")
    ? "detected"
    : any("error") || results.length === 0
      ? "error"
      : any("unknown")
        ? "unknown"
        : "clean";
  return { status, results };
}

/** One answer as read back: only known statuses, hashes, reasons and counts. */
const known = (result) => ({
  hash: result && HASH.test(result.hash) ? result.hash : "",
  status: result && STATUSES.includes(result.status) ? result.status : "error",
  ...(result && result.uploaded === true ? { uploaded: true } : {}),
  ...(result && Object.hasOwn(REASONS, result.reason) ? { reason: result.reason } : {}),
  ...(result && result.stats ? { stats: statsOf({ data: { attributes: { last_analysis_stats: result.stats } } }) } : {})
});

/**
 * The result as read back from a job output: only known statuses, ids, hashes and counts survive;
 * anything else becomes an error, which a person then answers.
 */
function parse(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return { status: "error", results: [] };
  }
  if (!value || !["not-configured", ...STATUSES].includes(value.status) || !Array.isArray(value.results)) return { status: "error", results: [] };
  const results = value.results.slice(0, 100).map((result) => ({
    id: result && ID.test(result.id) ? result.id : "?",
    ...known(result),
    ...(result && Array.isArray(result.files)
      ? { files: result.files.slice(0, MAX_FILES + 1).map((file) => ({ name: shown(file && file.name), ...known(file) })) }
      : {})
  }));
  return { status: value.status, results };
}

/** What VirusTotal says about one file, as the end of a line of the card. */
function answer(r) {
  if (r.status === "unknown") return `${REASONS[r.reason] || REASONS["not-fetched"]}.`;
  if (r.status === "error" || !r.stats) return "the lookup failed.";
  const s = r.stats;
  return (
    `${r.uploaded ? "uploaded for this scan, " : ""}${r.status === "detected" ? "**detected**" : "no detection"}: ` +
    `${s.malicious} malicious, ${s.suspicious} suspicious, ${s.undetected} undetected, ${s.harmless} harmless ` +
    `([report](https://www.virustotal.com/gui/file/${r.hash})).`
  );
}

/** The review card's section. */
function summarize(result) {
  if (result.status === "not-configured") return "VirusTotal: not configured.\n";
  const lines = ["## VirusTotal", "", "Looked up by SHA-256. A package that VirusTotal did not know is uploaded from its public address.", ""];
  for (const r of result.results) {
    lines.push(`- \`${r.id}\`: ${answer(r)}`);
    if (!r.files) continue;
    const quiet = r.files.filter((file) => file.status === "clean");
    lines.push(`  - Programs and libraries inside: ${r.files.length}, no detection in ${quiet.length}.`);
    for (const file of r.files) if (file.status !== "clean") lines.push(`  - \`${file.name}\`: ${answer(file)}`);
  }
  if (result.results.length === 0) lines.push("- No package was looked up.");
  return lines.join("\n") + "\n";
}

async function main(env, io) {
  let hashes = {};
  let urls = {};
  let native = [];
  try {
    hashes = JSON.parse(env.HASHES || "{}");
    urls = JSON.parse(env.URLS || "{}");
    native = JSON.parse(env.NATIVE || "[]");
  } catch {
    hashes = { "?": "" };
  }
  const result = await lookupAll(hashes, { ...io, apiKey: env.VT_API_KEY }, urls, native);
  io.log(result.status === "not-configured" ? "VirusTotal: not configured" : summarize(result));
  return result;
}

module.exports = { lookupAll, parse, summarize, main };

// The entry point the workflow runs.
/* node:coverage disable */
if (require.main === module) {
  const fs = require("fs");
  main(process.env, {
    // Ten minutes for a package on its way here or to VirusTotal, half a minute for a question.
    fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(init.headers && !init.body ? 30000 : 600000) }),
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    log: (text) => console.log(text)
  }).then((result) => {
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, "result=" + JSON.stringify(result) + "\n");
  });
}
/* node:coverage enable */
