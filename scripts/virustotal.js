// Asks VirusTotal what it already knows about each package, by its SHA-256 only: nothing is ever
// uploaded, so a package VirusTotal has not seen is "not known", not clean. report.yml runs it from
// the default branch in a job of its own, the only place the VT_API_KEY secret goes. Without the
// key it says "VirusTotal: not configured" and nothing else changes.
"use strict";

const API = "https://www.virustotal.com/api/v3/files/";
const ID = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const HASH = /^[0-9a-f]{64}$/;
const STATS = ["malicious", "suspicious", "undetected", "harmless"];
// The public API answers four requests a minute; a 429, a 5xx or a network error waits for the
// next minute, three tries in all.
const TRIES = 3;
const WAIT_MS = 61000;

/** The engine counts of one report, as numbers; anything else is zero. */
function statsOf(body) {
  const stats = body && body.data && body.data.attributes && body.data.attributes.last_analysis_stats;
  const out = {};
  for (const key of STATS) out[key] = Number.isInteger(stats && stats[key]) && stats[key] >= 0 ? stats[key] : 0;
  return out;
}

/**
 * @param {string} hash
 * @param {{ apiKey: string, fetch: Function, sleep: (ms: number) => Promise<void> }} io
 * @returns {Promise<{ status: "clean" | "detected" | "unknown" | "error", stats?: object }>}
 */
async function lookup(hash, io, attempt = 1) {
  let res;
  try {
    res = await io.fetch(API + hash, { headers: { "x-apikey": io.apiKey, accept: "application/json" } });
  } catch {
    // unreachable or timed out: the same wait as a refusal, then an error
    if (attempt >= TRIES) return { status: "error" };
    await io.sleep(WAIT_MS);
    return lookup(hash, io, attempt + 1);
  }
  if (res.status === 404) return { status: "unknown" };
  if ((res.status === 429 || res.status >= 500) && attempt < TRIES) {
    await io.sleep(WAIT_MS);
    return lookup(hash, io, attempt + 1);
  }
  if (res.status !== 200) return { status: "error" };
  let body;
  try {
    body = await res.json();
  } catch {
    return { status: "error" };
  }
  const stats = statsOf(body);
  return { status: stats.malicious + stats.suspicious > 0 ? "detected" : "clean", stats };
}

/**
 * @param {Record<string, string>} hashes entry id to package SHA-256
 * @param {{ apiKey: string | undefined, fetch: Function, sleep: (ms: number) => Promise<void> }} io
 * @returns {Promise<{ status: string, results: object[] }>} status: not-configured, clean, detected or error
 */
async function lookupAll(hashes, io) {
  if (!io.apiKey) return { status: "not-configured", results: [] };
  const results = [];
  for (const [id, hash] of Object.entries(hashes)) {
    if (!ID.test(id) || !HASH.test(hash)) {
      results.push({ id: ID.test(id) ? id : "?", hash: "", status: "error" });
      continue;
    }
    results.push({ id, hash, ...(await lookup(hash, io)) });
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
    ...(result && result.stats ? { stats: statsOf({ data: { attributes: { last_analysis_stats: result.stats } } }) } : {})
  }));
  return { status: value.status, results };
}

/** The review card's section. */
function summarize(result) {
  if (result.status === "not-configured") return "VirusTotal: not configured.\n";
  const lines = ["## VirusTotal", "", "Looked up by SHA-256 only; nothing was uploaded.", ""];
  for (const r of result.results) {
    if (r.status === "unknown") lines.push(`- \`${r.id}\`: not known to VirusTotal.`);
    else if (r.status === "error" || !r.stats) lines.push(`- \`${r.id}\`: the lookup failed.`);
    else {
      const s = r.stats;
      const verdict = r.status === "detected" ? "**detected**" : "no detection";
      lines.push(
        `- \`${r.id}\`: ${verdict}: ${s.malicious} malicious, ${s.suspicious} suspicious, ` +
          `${s.undetected} undetected, ${s.harmless} harmless ([report](https://www.virustotal.com/gui/file/${r.hash})).`
      );
    }
  }
  if (result.results.length === 0) lines.push("- No package was looked up.");
  return lines.join("\n") + "\n";
}

async function main(env, io) {
  let hashes = {};
  try {
    hashes = JSON.parse(env.HASHES || "{}");
  } catch {
    hashes = { "?": "" };
  }
  const result = await lookupAll(hashes, { ...io, apiKey: env.VT_API_KEY });
  io.log(result.status === "not-configured" ? "VirusTotal: not configured" : summarize(result));
  return result;
}

module.exports = { lookup, lookupAll, parse, summarize, main };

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
