// Run with: node --test scripts/
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const dir = path.join(__dirname, "..", ".github", "workflows");
const STATUS = /\b(?:always|cancelled|failure)\(\)/;

// Each job's needs and its `if` text, read from the two-space job keys of a workflow file.
function jobsOf(text) {
  const jobs = {};
  let job = null;
  let inIf = false;
  const lines = text.split("\n");
  for (const line of lines.slice(lines.indexOf("jobs:") + 1)) {
    const key = /^ {2}([a-z0-9_-]+):\s*$/.exec(line);
    if (key) {
      job = jobs[key[1]] = { needs: [], if: "" };
      inIf = false;
      continue;
    }
    if (!job) continue;
    const needs = /^ {4}needs:\s*(.+)$/.exec(line);
    if (needs) job.needs = needs[1].replace(/[[\]]/g, "").split(",").map((need) => need.trim());
    const condition = /^ {4}if:\s*(.*)$/.exec(line);
    if (condition) job.if = condition[1];
    else if (inIf && /^ {6}/.test(line)) job.if += ` ${line.trim()}`;
    inIf = Boolean(condition) || (inIf && /^ {6}/.test(line));
  }
  return jobs;
}

// A job with an `if` but no status function gets an implicit success(), which is false when any
// earlier job in its chain was skipped, even one its own needs ran past with !cancelled(). Then it
// is skipped without a word: report.yml's merge job skipped this way after the release job came.
test("a job after one that runs past a skipped job says so in its own if", () => {
  for (const file of fs.readdirSync(dir).filter((name) => name.endsWith(".yml"))) {
    const jobs = jobsOf(fs.readFileSync(path.join(dir, file), "utf8"));
    for (const [name, job] of Object.entries(jobs)) {
      const past = job.needs.filter((need) => STATUS.test(jobs[need]?.if ?? ""));
      if (past.length) assert.match(job.if, STATUS, `${file}: ${name} needs ${past.join(", ")}, so its if needs !cancelled()`);
    }
  }
});

test("the reader sees needs and a folded if", () => {
  const jobs = jobsOf("on: push\njobs:\n  a:\n    if: >-\n      !cancelled() &&\n      true\n    steps: []\n  b:\n    needs: [a, c]\n");
  assert.deepEqual(jobs.a, { needs: [], if: ">- !cancelled() && true" });
  assert.deepEqual(jobs.b.needs, ["a", "c"]);
});

// GitHub refuses (403) to let an App write a workflow file without the workflows permission. A
// rebase merge of a pull request that changes one, after main moved, writes new ones: #114 was
// approved and refused this way.
test("every job that merges pull requests may write workflow files", () => {
  for (const file of fs.readdirSync(dir).filter((name) => name.endsWith(".yml"))) {
    const text = fs.readFileSync(path.join(dir, file), "utf8");
    if (text.includes("scripts/merge-pr.js")) assert.match(text, /permission-workflows: write/, file);
  }
});

// Run again by hand, an old publish must not sign its old entries over newer ones.
test("publish stops when main has newer files of any path that starts it", () => {
  const text = fs.readFileSync(path.join(dir, "publish.yml"), "utf8");
  const paths = JSON.parse(/^ {4}paths: (\[.*\])$/m.exec(text)[1]).map((name) => name.replace(/\/\*\*$/, ""));
  assert.ok(text.includes(`git diff --quiet HEAD FETCH_HEAD -- ${paths.join(" ")}`));
});

// An update cleared on an older main does not merge (merge-pr.js); only the bump run makes it
// again on main. With a paths filter on its push trigger, a merge of anything else left the other
// cleared updates waiting for the next look.
test("the update bot runs after every push to main", () => {
  const text = fs.readFileSync(path.join(dir, "bump.yml"), "utf8");
  const push = /\n {2}push:\n((?: {4}.*\n)+)/.exec(text);
  assert.ok(push, "bump.yml runs on push");
  assert.match(push[1], /branches: \[main\]/);
  assert.doesNotMatch(push[1], /paths/);
});

// A pull request can write a cache, and its later runs read that one before main's: ClamAV's
// signatures with a list of allowed files among them would call any file clean.
test("no workflow of a pull request's scan reads a cache", () => {
  for (const file of ["scan.yml", "arm.yml"]) {
    assert.doesNotMatch(fs.readFileSync(path.join(dir, file), "utf8"), /uses: actions\/cache/, file);
  }
});
