// Asks VirusTotal what it knows about each package, by its SHA-256. A package VirusTotal has not
// seen is fetched from its public address, checked against the pinned hash, uploaded, and its
// analysis is awaited for about 30 minutes; one that is still not analysed then is "not known",
// never clean. report.yml runs it from the default branch in a job of its own, the only place the
// VT_API_KEY secret goes. Without the key it says "VirusTotal: not configured" and nothing else
// changes.
"use strict";

const crypto = require("crypto");

const API = "https://www.virustotal.com/api/v3/";
const ID = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const HASH = /^[0-9a-f]{64}$/;
const STATS = ["malicious", "suspicious", "undetected", "harmless"];
// The public API answers four requests a minute; a 429, a 5xx or a network error waits for the
// next minute, three tries in all.
const TRIES = 3;
const WAIT_MS = 61000;
// An upload's analysis is asked for once a minute, 30 times.
const POLLS = 30;
// The largest file the plain upload takes; every package so far is under 16 MB.
const MAX_UPLOAD = 32 * 1024 * 1024;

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

/**
 * One call to VirusTotal with the key. A refusal, a server error or a lost connection waits for the
 * next minute and tries again, three tries in all.
 * @returns {Promise<{ status: number, body?: object } | null>} null when it never got an answer
 */
async function call(path, io, init = {}, attempt = 1) {
  let res;
  try {
    res = await io.fetch(API + path, { ...init, headers: { "x-apikey": io.apiKey, accept: "application/json" } });
  } catch {
    res = null;
  }
  if ((!res || res.status === 429 || res.status >= 500) && attempt < TRIES) {
    await io.sleep(WAIT_MS);
    return call(path, io, init, attempt + 1);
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
 * @param {{ apiKey: string, fetch: Function, sleep: (ms: number) => Promise<void> }} io
 * @returns {Promise<{ status: "clean" | "detected" | "unknown" | "error", stats?: object }>}
 */
async function lookup(hash, io) {
  const res = await call("files/" + hash, io);
  if (res && res.status === 404) return { status: "unknown" };
  if (!res || !res.body) return { status: "error" };
  const stats = statsOf(res.body);
  return { status: verdict(stats), stats };
}

/**
 * Uploads a package VirusTotal does not know and waits for its analysis. The file comes from its
 * public address, without the key, and goes up only when it has exactly the pinned hash.
 * @returns {Promise<{ status: "clean" | "detected" | "unknown" | "error", stats?: object, uploaded?: true }>}
 */
async function submit(hash, url, io) {
  if (!/^https:\/\/[^\s]+$/.test(url || "")) return { status: "unknown" };
  let bytes;
  try {
    const res = await io.fetch(url, {});
    if (res.status !== 200) return { status: "unknown" };
    bytes = Buffer.from(await res.arrayBuffer());
  } catch {
    return { status: "unknown" };
  }
  if (bytes.length > MAX_UPLOAD || crypto.createHash("sha256").update(bytes).digest("hex") !== hash) {
    return { status: "unknown" };
  }
  const form = new FormData();
  form.append("file", new Blob([bytes]), hash);
  const posted = await call("files", io, { method: "POST", body: form });
  const id = posted && posted.body && posted.body.data && posted.body.data.id;
  if (typeof id !== "string" || !/^[A-Za-z0-9=_-]{1,200}$/.test(id)) return { status: "error" };
  for (let poll = 0; poll < POLLS; poll++) {
    await io.sleep(WAIT_MS);
    const res = await call("analyses/" + id, io);
    if (!res || !res.body) return { status: "error", uploaded: true };
    const attributes = (res.body.data && res.body.data.attributes) || {};
    const file = res.body.meta && res.body.meta.file_info;
    if (!file || file.sha256 !== hash) return { status: "error", uploaded: true };
    if (attributes.status === "completed") {
      const stats = statsOf({ data: { attributes: { last_analysis_stats: attributes.stats } } });
      const status = verdict(stats);
      if (status !== "unknown") return { status, stats, uploaded: true };
    }
  }
  return { status: "unknown", uploaded: true };
}

/**
 * @param {Record<string, string>} hashes entry id to package SHA-256
 * @param {{ apiKey: string | undefined, fetch: Function, sleep: (ms: number) => Promise<void> }} io
 * @param {Record<string, string>} urls entry id to the package's public address, for an upload
 * @returns {Promise<{ status: string, results: object[] }>} status: not-configured, clean, detected or error
 */
async function lookupAll(hashes, io, urls = {}) {
  if (!io.apiKey) return { status: "not-configured", results: [] };
  const results = [];
  for (const [id, hash] of Object.entries(hashes)) {
    if (!ID.test(id) || !HASH.test(hash)) {
      results.push({ id: ID.test(id) ? id : "?", hash: "", status: "error" });
      continue;
    }
    const known = await lookup(hash, io);
    results.push({ id, hash, ...(known.status === "unknown" ? await submit(hash, urls[id], io) : known) });
  }
  const any = (status) => results.some((result) => result.status === status);
  // A package VirusTotal never saw says nothing about it: "unknown", which a person answers.
  const status = any("detected")
    ? "detected"
    : any("error") || results.length === 0
      ? "error"
      : any("unknown")
        ? "unknown"
        : "clean";
  return { status, results };
}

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
  const statuses = ["not-configured", "clean", "detected", "unknown", "error"];
  if (!value || !statuses.includes(value.status) || !Array.isArray(value.results)) return { status: "error", results: [] };
  const results = value.results.slice(0, 100).map((result) => ({
    id: result && ID.test(result.id) ? result.id : "?",
    hash: result && HASH.test(result.hash) ? result.hash : "",
    status: result && ["clean", "detected", "unknown", "error"].includes(result.status) ? result.status : "error",
    ...(result && result.uploaded === true ? { uploaded: true } : {}),
    ...(result && result.stats ? { stats: statsOf({ data: { attributes: { last_analysis_stats: result.stats } } }) } : {})
  }));
  return { status: value.status, results };
}

/** The review card's section. */
function summarize(result) {
  if (result.status === "not-configured") return "VirusTotal: not configured.\n";
  const lines = ["## VirusTotal", "", "Looked up by SHA-256. A package that VirusTotal did not know is uploaded from its public address.", ""];
  for (const r of result.results) {
    const sent = r.uploaded ? "uploaded for this scan, " : "";
    if (r.status === "unknown" && r.uploaded) lines.push(`- \`${r.id}\`: uploaded, but not analysed within 30 minutes.`);
    else if (r.status === "unknown") lines.push(`- \`${r.id}\`: not known to VirusTotal, and not uploaded.`);
    else if (r.status === "error" || !r.stats) lines.push(`- \`${r.id}\`: the lookup failed.`);
    else {
      const s = r.stats;
      const found = r.status === "detected" ? "**detected**" : "no detection";
      lines.push(
        `- \`${r.id}\`: ${sent}${found}: ${s.malicious} malicious, ${s.suspicious} suspicious, ` +
          `${s.undetected} undetected, ${s.harmless} harmless ([report](https://www.virustotal.com/gui/file/${r.hash})).`
      );
    }
  }
  if (result.results.length === 0) lines.push("- No package was looked up.");
  return lines.join("\n") + "\n";
}

async function main(env, io) {
  let hashes = {};
  let urls = {};
  try {
    hashes = JSON.parse(env.HASHES || "{}");
    urls = JSON.parse(env.URLS || "{}");
  } catch {
    hashes = { "?": "" };
  }
  const result = await lookupAll(hashes, { ...io, apiKey: env.VT_API_KEY }, urls);
  io.log(result.status === "not-configured" ? "VirusTotal: not configured" : summarize(result));
  return result;
}

module.exports = { lookup, submit, lookupAll, parse, summarize, main };

// The entry point the workflow runs.
/* node:coverage disable */
if (require.main === module) {
  const fs = require("fs");
  main(process.env, {
    fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(30000) }),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    log: (text) => console.log(text)
  }).then((result) => {
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, "result=" + JSON.stringify(result) + "\n");
  });
}
/* node:coverage enable */
