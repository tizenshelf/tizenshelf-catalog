// Run with: node --test scripts/
"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { mayMerge } = require("./merge-gate.js");

const HEAD = "a".repeat(40);
const good = () => ({
  enabled: true,
  decision: { label: "auto-merge", wouldMerge: true, scannedSha: HEAD },
  scannedHead: HEAD,
  currentHead: HEAD,
  botId: 77,
  pr: {
    userId: 77,
    headRepo: "owner/catalog",
    headRef: "bump/tizentube-1.16.0",
    baseRef: "main",
    commits: [{ authorId: 77, committerId: 77 }]
  },
  run: { headRepositoryId: 5, headBranch: "bump/tizentube-1.16.0" },
  repo: { id: 5, fullName: "owner/catalog", defaultBranch: "main" },
  onlyEntries: true,
  entries: ["tizentube"],
  watched: []
});
const refused = (change, pattern) => {
  const result = mayMerge({ ...good(), ...change });
  assert.equal(result.merge, false);
  assert.ok(result.reasons.some((reason) => pattern.test(reason)), result.reasons.join(" | "));
};

test("every condition together merges", () => {
  assert.deepEqual(mayMerge(good()), { merge: true, reasons: [] });
});

test("the switch is off unless the variable is exactly true", () => {
  refused({ enabled: false }, /switched off/);
});

test("a person decides when the scan says so, or said nothing", () => {
  refused({ decision: { label: "needs-review", wouldMerge: false, scannedSha: HEAD } }, /person has to decide/);
  refused({ decision: { label: "auto-merge", wouldMerge: false, scannedSha: HEAD } }, /person has to decide/);
  refused({ decision: null }, /person has to decide/);
});

const withPr = (change) => ({ pr: { ...good().pr, ...change } });

test("only the update bot's pull requests merge alone, by numeric id, with no default", () => {
  refused(withPr({ userId: 78 }), /not the update bot's/);
  refused({ botId: undefined }, /numeric id is not set/);
  refused({ botId: 0 }, /numeric id is not set/);
  refused({ botId: NaN }, /numeric id is not set/);
});

test("the pull request must be the bot's own bump branch in this repository", () => {
  refused(withPr({ headRepo: "fork/catalog" }), /branch of this repository/);
  refused({ run: { headRepositoryId: 6, headBranch: "bump/tizentube-1.16.0" } }, /branch of this repository/);
  refused(withPr({ headRef: "feature" }), /bump branches/);
  refused({ run: { headRepositoryId: 5, headBranch: "bump/other-1" } }, /bump branches/);
  refused(withPr({ baseRef: "release" }), /default branch/);
  refused(withPr({ commits: [] }), /Not every commit/);
  refused(withPr({ commits: [{ authorId: 77, committerId: 77 }, { authorId: 9, committerId: 77 }] }), /Not every commit/);
  refused(withPr({ commits: [{ authorId: 77, committerId: 9 }] }), /Not every commit/);
});

test("a force-push after the scan stops the merge", () => {
  refused({ currentHead: "b".repeat(40) }, /changed after it was scanned/);
  refused({ decision: { label: "auto-merge", wouldMerge: true, scannedSha: "c".repeat(40) } }, /does not match/);
  refused({ currentHead: undefined }, /unknown/);
  refused({ scannedHead: "main" }, /unknown/);
});

test("anything but entries, and a watched upstream, need a person", () => {
  refused({ onlyEntries: false }, /more than app entries/);
  refused({ entries: [] }, /more than app entries/);
  refused({ watched: ["tizentube"] }, /upstream of tizentube changed/);
  assert.equal(mayMerge({ ...good(), watched: ["other"] }).merge, true);
});

test("several doubts are all listed", () => {
  const result = mayMerge({ ...good(), enabled: false, ...withPr({ userId: 1 }), watched: ["tizentube"] });
  assert.equal(result.reasons.length, 3);
});
