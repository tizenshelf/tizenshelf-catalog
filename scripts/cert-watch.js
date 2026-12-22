// Watches every certificate Fulcio issues for the catalog's signing identity, and checks each one
// against this repository's runs. A signature a TV accepts needs a Fulcio certificate whose SAN is
// publish.yml, timestamp.yml or recovery.yml on main; Fulcio logs every certificate it issues in
// its Certificate Transparency log before it hands it out. That log grows by about 125000
// certificates an hour and serves them about 480 at a time, so it can be read in full, unlike
// Rekor (about 1.2 million entries an hour, ten at a time) or Rekor's search index (it takes an
// e-mail address, not a workflow URI).
//
// Each certificate for the identity must name a run of this repository (the run invocation URI
// extension) that is publish.yml, timestamp.yml or recovery.yml on main, at the commit the
// certificate names, and the certificate must be issued while that run ran. Every timestamp.yml
// run that succeeded inside the part of the log read must show up there, or the log read is not
// the one Fulcio writes to. The checkpoint (the next log index) is written after every checked
// batch; a batch with a problem is not passed, and a part read that misses a run is read again, so
// every later run reports it again. A log whose head is over six hours old fails too.
// Usage: node scripts/cert-watch.js CHECKPOINT_FILE (environment: GH_TOKEN, GITHUB_REPOSITORY,
// START to begin a lost checkpoint at a log index or at "now").
"use strict";

const fs = require("node:fs");

const CT = "https://ctfe.sigstore.dev/2022";
const WORKFLOWS = [
  ".github/workflows/publish.yml",
  ".github/workflows/timestamp.yml",
  ".github/workflows/recovery.yml"
];
const RUN_URI = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/actions\/runs\/(\d+)(\/attempts\/\d+)?$/;
// Fulcio's extensions 1.3.6.1.4.1.57264.1.<n>, as DER without the last arc.
const FULCIO_OID = Buffer.from("060a2b0601040183bf3001", "hex");
const SAN_OID = Buffer.from("0603551d11", "hex");
const BATCH = 500;
const PARALLEL = 4;
const BUDGET_MS = 25 * 60 * 1000;
const MAX_LAG_HOURS = 6;
// A Fulcio certificate is issued during the run that asks for it; allow for clock skew.
const SKEW_MS = 5 * 60 * 1000;

/** The identities a TV trusts: the signing workflows and the recovery workflow on main. */
function subjectPattern(repo) {
  const escaped = ("https://github.com/" + repo).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return "^" + escaped + "/\\.github/workflows/(publish|timestamp|recovery)\\.yml@refs/heads/main$";
}

/** Reads a DER length at `at`; returns [length, offset of the value]. */
function length(der, at) {
  const first = der[at];
  if (first < 0x80) return [first, at + 1];
  const count = first & 0x7f;
  if (count < 1 || count > 3) throw new Error("bad DER length");
  let value = 0;
  for (let i = 1; i <= count; i++) value = value * 256 + der[at + i];
  return [value, at + 1 + count];
}

/** The OCTET STRING value of the extension whose OID (as DER) is `oid`, or null. */
function extension(der, oid) {
  const at = der.indexOf(oid);
  if (at < 0) return null;
  let i = at + oid.length;
  if (der[i] === 0x01) i += 3; // the "critical" flag
  if (der[i] !== 0x04) return null;
  const [size, start] = length(der, i + 1);
  return der.subarray(start, start + size);
}

/** Fulcio extension 1.3.6.1.4.1.57264.1.<n> as text (a DER UTF8String), or null. */
function fulcio(der, n) {
  const value = extension(der, Buffer.concat([FULCIO_OID, Buffer.from([n])]));
  if (!value || value[0] !== 0x0c) return null;
  const [size, start] = length(value, 1);
  return value.subarray(start, start + size).toString("utf8");
}

/** The URIs in the subject alternative name. */
function sanUris(der) {
  const value = extension(der, SAN_OID);
  if (!value || value[0] !== 0x30) return [];
  const [size, start] = length(value, 1);
  const uris = [];
  for (let i = start; i < start + size; ) {
    const tag = value[i];
    const [itemSize, itemStart] = length(value, i + 1);
    if (tag === 0x86) uris.push(value.subarray(itemStart, itemStart + itemSize).toString("utf8"));
    i = itemStart + itemSize;
  }
  return uris;
}

/**
 * One get-entries leaf: its log timestamp (ms) and the certificate it logs, as DER (the
 * TBSCertificate of a precertificate entry, or the whole certificate of an x509 entry).
 */
function leafCertificate(leafInput) {
  const leaf = Buffer.from(leafInput, "base64");
  const timestamp = Number(leaf.readBigUInt64BE(2));
  const type = leaf.readUInt16BE(10);
  const at = type === 1 ? 12 + 32 : 12;
  const size = leaf.readUIntBE(at, 3);
  return { timestamp, der: leaf.subarray(at + 3, at + 3 + size) };
}

/** The certificates in a batch of leaves that claim one of the trusted identities. */
function claimed(leaves, firstIndex, repo) {
  const needle = Buffer.from("github.com/" + repo + "/.github/workflows/");
  const identity = new RegExp(subjectPattern(repo));
  const found = [];
  leaves.forEach((leafInput, offset) => {
    const { timestamp, der } = leafCertificate(leafInput);
    if (der.indexOf(needle) < 0) return;
    const san = sanUris(der).find((uri) => identity.test(uri));
    if (!san) return;
    found.push({
      index: firstIndex + offset,
      timestamp,
      san,
      runUri: fulcio(der, 21),
      commit: fulcio(der, 13)
    });
  });
  return found;
}

/** Why a claimed certificate is not one of this repository's signing runs, or null. */
function problem(cert, run, repo) {
  const match = cert.runUri && RUN_URI.exec(cert.runUri);
  if (!match) return "names no workflow run";
  if (match[1] !== repo) return "was made by a run of " + match[1];
  if (!run) return "names run " + match[2] + ", which this repository does not have";
  if (!WORKFLOWS.includes(run.path)) return "was made by " + run.path;
  if (run.head_branch !== "main") return "was made on " + run.head_branch;
  if (cert.commit !== run.head_sha) return "names commit " + cert.commit + ", run " + match[2] + " ran " + run.head_sha;
  // From its creation: a run started again keeps the certificates of its first attempt.
  const from = Date.parse(run.created_at) - SKEW_MS;
  const to = Date.parse(run.updated_at) + SKEW_MS;
  if (cert.timestamp < from || cert.timestamp > to) return "was issued outside run " + match[2];
  return null;
}

/** The run id a claimed certificate names, or null. */
function runId(cert) {
  const match = cert.runUri && RUN_URI.exec(cert.runUri);
  return match ? match[2] : null;
}

/**
 * The timestamp.yml runs that succeeded inside [from, to] (log time, ms) but whose certificate
 * the log read did not show: each signs once, so the log read is not complete.
 */
function unseen(runs, seenRunIds, from, to) {
  return runs.filter(
    (run) =>
      run.conclusion === "success" &&
      Date.parse(run.run_started_at) >= from &&
      Date.parse(run.updated_at) <= to &&
      !seenRunIds.has(String(run.id))
  );
}

/** Reads `count` leaves from `start`, in as many requests as the log needs. */
async function leaves(io, start, count) {
  const out = [];
  while (out.length < count) {
    const from = start + out.length;
    const got = (await io.ct(`/ct/v1/get-entries?start=${from}&end=${start + count - 1}`)).entries;
    if (!got || got.length === 0) throw new Error(`the log returned no entries from ${from}`);
    out.push(...got.map((entry) => entry.leaf_input));
  }
  return out;
}

/**
 * Checks the log from the checkpoint on. Returns { ok, lines, next }: `next` is the first index
 * not yet passed, written to the checkpoint at the start and after every batch.
 */
async function watch(io, { start, now, budgetMs = BUDGET_MS }) {
  const lines = [];
  const sth = await io.ct("/ct/v1/get-sth");
  const end = sth.tree_size;
  let next = start === "now" ? end : Number(start);
  if (!Number.isSafeInteger(next) || next < 0 || next > end) {
    throw new Error(`the checkpoint ${start} is not an index of a log of ${end} entries`);
  }
  // Kept from the start: a watch begun at "now", or one stopped by its first batch, still leaves
  // the next run a place to begin (else every scheduled run fails with no checkpoint).
  io.save(next);
  const headHours = (now() - sth.timestamp) / 3600000;
  if (!(headHours <= MAX_LAG_HOURS)) {
    lines.push(`The log has not grown for ${headHours.toFixed(1)} hours: Fulcio may write to another log now.`);
    return { ok: false, lines, next };
  }
  const firstIndex = next;
  const started = io.started ?? now();
  const seen = new Set();
  let firstTime = null;
  let lastTime = null;
  let checked = 0;
  while (next < end && now() - started < budgetMs) {
    const starts = [];
    for (let i = 0; i < PARALLEL && next + i * BATCH < end; i++) starts.push(next + i * BATCH);
    const batches = await Promise.all(
      starts.map((from) => leaves(io, from, Math.min(BATCH, end - from)))
    );
    for (let b = 0; b < batches.length; b++) {
      const from = starts[b];
      const batch = batches[b];
      const times = [leafCertificate(batch[0]).timestamp, leafCertificate(batch.at(-1)).timestamp];
      firstTime = firstTime ?? times[0];
      const bad = [];
      for (const cert of claimed(batch, from, io.repo)) {
        const id = runId(cert);
        const why = problem(cert, id ? await io.run(id) : null, io.repo);
        if (why) bad.push(`Log entry ${cert.index} (${cert.san}) ${why}.`);
        else seen.add(id);
      }
      if (bad.length) {
        lines.push(...bad);
        lines.push(`Unexplained certificates for the catalog's identity; the checkpoint stays at ${from}.`);
        return { ok: false, lines, next };
      }
      lastTime = times[1];
      checked += batch.length;
      next = from + batch.length;
      io.save(next);
    }
  }
  if (checked > 0) {
    const missing = unseen(await io.timestampRuns(firstTime), seen, firstTime, lastTime);
    if (missing.length) {
      // The next run must read this part again, or it would pass without the missing certificate.
      io.save(firstIndex);
      lines.push(
        `The log shows no certificate for timestamp.yml run(s) ${missing.map((run) => run.id).join(", ")}, ` +
          "which signed in the part read: it is not the log Fulcio writes to, or it is incomplete."
      );
      return { ok: false, lines, next: firstIndex };
    }
  }
  const lagHours = lastTime === null ? 0 : (now() - lastTime) / 3600000;
  lines.push(
    `Read log entries ${firstIndex} to ${next - 1} (${checked}); ${seen.size} certificate(s) for the identity, all from our runs; ${end - next} left, ${lagHours.toFixed(1)} hours behind.`
  );
  if (next < end && lagHours > MAX_LAG_HOURS) {
    lines.push(`The watch is more than ${MAX_LAG_HOURS} hours behind the log.`);
    return { ok: false, lines, next };
  }
  return { ok: true, lines, next };
}

if (require.main === module) {
  const file = process.argv[2];
  const repo = process.env.GITHUB_REPOSITORY;
  // The CT log and GitHub's API refuse or break now and then: a 429, a 5xx or a network error is
  // tried again after each of these waits (seconds, up to half again at random so that the parallel
  // requests do not come back together) or the Retry-After asked (up to 2 minutes). The log still
  // refused after 40 s on 18 and 19 December. Anything else, or the last failure, fails the run.
  const WAITS = [10, 30, 60, 120, 240];
  const json = async (url, headers, attempt = 1) => {
    let res;
    try {
      res = await fetch(url, { headers, signal: AbortSignal.timeout(60000) });
    } catch (error) {
      if (attempt > WAITS.length) throw error;
    }
    if (res && res.status === 404) return null;
    if (res && res.ok) return res.json();
    const transient = !res || res.status === 429 || res.status >= 500;
    if (!transient || attempt > WAITS.length) throw new Error(url + " answered " + res.status);
    const asked = Number(res && res.headers.get("retry-after"));
    const wait = Number.isFinite(asked) && asked > 0 ? Math.min(asked, 120) : WAITS[attempt - 1] * (1 + Math.random() / 2);
    await new Promise((resolve) => setTimeout(resolve, wait * 1000));
    return json(url, headers, attempt + 1);
  };
  const github = (path) =>
    json("https://api.github.com/repos/" + repo + path, {
      authorization: "Bearer " + process.env.GH_TOKEN,
      accept: "application/vnd.github+json"
    });
  let start = process.env.START;
  try {
    start = start || fs.readFileSync(file, "utf8").trim();
  } catch {
    // no checkpoint: START must say where to begin
  }
  const io = {
    repo,
    started: Date.now(),
    ct: async (path) => {
      const answer = await json(CT + path);
      if (!answer) throw new Error(CT + path + " answered 404");
      return answer;
    },
    run: (id) => github("/actions/runs/" + id),
    timestampRuns: async (from) => {
      const since = new Date(from - 3600000).toISOString();
      const answer = await github(
        `/actions/workflows/timestamp.yml/runs?branch=main&status=success&per_page=100&created=>=${since}`
      );
      return answer ? answer.workflow_runs : [];
    },
    save: (next) => fs.writeFileSync(file, String(next) + "\n")
  };
  if (!start) {
    console.log("::error::No checkpoint. Run the workflow by hand with start set to a log index, or to now.");
    process.exit(1);
  }
  watch(io, { start, now: Date.now }).then(
    (result) => {
      for (const line of result.lines) console.log(result.ok ? line : "::error::" + line);
      process.exit(result.ok ? 0 : 1);
    },
    (error) => {
      console.log("::error::The certificate log could not be read: " + error.message);
      process.exit(1);
    }
  );
}

module.exports = {
  subjectPattern,
  fulcio,
  sanUris,
  leafCertificate,
  claimed,
  problem,
  unseen,
  watch
};
