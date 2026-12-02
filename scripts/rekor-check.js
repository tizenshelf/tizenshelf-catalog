// Checks every Rekor entry the log monitor found under the catalog's signing identity against this
// repository's workflow runs. Each Fulcio certificate names the run that asked for it; a signature
// whose run does not exist, is not publish.yml or timestamp.yml of this repository, or did not run
// on main, means someone signed as the catalog without the catalog's workflows. rekor-monitor.yml
// runs it and fails (which files an issue) when anything is left over.
"use strict";

const fs = require("node:fs");

const REKOR = "https://rekor.sigstore.dev/api/v1/log/entries?logIndex=";
// 1.3.6.1.4.1.57264.1.21, Fulcio's "Run Invocation URI", as DER.
const RUN_OID = Buffer.from("060a2b0601040183bf300115", "hex");
const RUN_URI = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/actions\/runs\/(\d+)(\/attempts\/\d+)?$/;
const WORKFLOWS = [
  ".github/workflows/publish.yml",
  ".github/workflows/timestamp.yml",
  ".github/workflows/recovery.yml"
];

/**
 * The certificate subjects the monitor searches for: the identities a TV trusts (the signing
 * workflows and the recovery workflow on main), not every workflow here (scorecard.yml signs too).
 * Written for RE2 (rekor-monitor) and JavaScript alike.
 */
function subjectPattern(repo) {
  const escaped = ("https://github.com/" + repo).replace(/[.]/g, "\\.");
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

/** The run invocation URI in a DER certificate, or null. */
function runUri(der) {
  const at = der.indexOf(RUN_OID);
  if (at < 0) return null;
  let i = at + RUN_OID.length;
  if (der[i] === 0x01) i += 3; // the "critical" flag
  if (der[i] !== 0x04) return null;
  const [, inner] = length(der, i + 1);
  if (der[inner] !== 0x0c) return null;
  const [size, start] = length(der, inner + 1);
  return der.subarray(start, start + size).toString("utf8");
}

/** The certificate of a hashedrekord entry as Rekor serves it, as DER. */
function certificateOf(answer) {
  const entry = Object.values(answer || {})[0];
  const body = JSON.parse(Buffer.from(entry.body, "base64").toString("utf8"));
  const pem = Buffer.from(body.spec.signature.publicKey.content, "base64").toString("utf8");
  const b64 = pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  return Buffer.from(b64, "base64");
}

/** Why one entry does not match a run of this repository's signing workflows on main, or null. */
async function problem(index, io) {
  const uri = runUri(certificateOf(await io.rekor(index)));
  const match = uri && RUN_URI.exec(uri);
  if (!match) return "names no workflow run";
  if (match[1] !== io.repo) return "was made by a run of " + match[1];
  const run = await io.run(match[2]);
  if (!run) return "names run " + match[2] + ", which this repository does not have";
  if (!WORKFLOWS.includes(run.path)) return "was made by " + run.path;
  if (run.head_branch !== "main") return "was made on " + run.head_branch;
  return null;
}

/** The log indexes in rekor-monitor's json output: one found entry per line. */
function foundIndexes(text) {
  return text
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line).Index);
}

async function main(env, io) {
  let text = "";
  try {
    text = fs.readFileSync(env.FOUND, "utf8");
  } catch {
    // nothing found in this window
  }
  const bad = [];
  for (const index of foundIndexes(text)) {
    let why;
    try {
      why = await problem(index, io);
    } catch (error) {
      why = "could not be checked: " + error.message;
    }
    if (why) bad.push("Rekor entry " + index + " " + why);
  }
  for (const line of bad) io.log(line);
  io.log("Rekor: " + foundIndexes(text).length + " catalog signature(s) checked, " + bad.length + " unexplained.");
  return bad.length === 0;
}

if (require.main === module && process.argv[2] === "subject") {
  process.stdout.write(subjectPattern(process.argv[3]));
} else if (require.main === module) {
  const json = async (url, headers) => {
    const res = await fetch(url, { headers });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(url + " answered " + res.status);
    return res.json();
  };
  const repo = process.env.GITHUB_REPOSITORY;
  const io = {
    repo,
    rekor: (index) => json(REKOR + Number(index)),
    run: (id) =>
      json("https://api.github.com/repos/" + repo + "/actions/runs/" + id, {
        authorization: "Bearer " + process.env.GH_TOKEN,
        accept: "application/vnd.github+json"
      }),
    log: (line) => console.log(line)
  };
  main(process.env, io).then((ok) => process.exit(ok ? 0 : 1), (error) => {
    console.error(error);
    process.exit(1);
  });
}

module.exports = { runUri, certificateOf, problem, foundIndexes, main, subjectPattern };
