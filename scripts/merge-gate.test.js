// Run with: node --test scripts/
"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const {
  mayMerge, ownerApproved, mergeBlockers, blockers, dependabotBlockers, checksPending, DEPENDABOT_ID, WAITS_FOR_OWNER, MAIN_MOVED,
  SCAN_UNFINISHED, cardFooter,
} = require("./merge-gate.js");

const HEAD = "a".repeat(40);
const good = () => ({
  enabled: true,
  decision: { label: "auto-merge", finished: true, wouldMerge: true, scannedSha: HEAD },
  scannedHead: HEAD,
  currentHead: HEAD,
  botId: 77,
  pr: {
    userId: 77,
    headRepo: "owner/catalog",
    headRef: "bump/tizentube-1.16.0",
    baseRef: "main",
    commits: [{ authorId: 77, committerId: 77, verified: true }]
  },
  run: { headRepositoryId: 5, headBranch: "bump/tizentube-1.16.0" },
  repo: { id: 5, fullName: "owner/catalog", defaultBranch: "main" },
  onlyEntries: true,
  entries: ["tizentube"],
  watched: [],
  virustotal: { status: "clean" }
});
const refused = (change, pattern) => {
  const result = mayMerge({ ...good(), ...change });
  assert.equal(result.merge, false);
  assert.ok(result.reasons.some((reason) => pattern.test(reason)), result.reasons.join(" | "));
};

test("every condition together merges", () => {
  assert.deepEqual(mayMerge(good()), { merge: true, ownRelease: false, reasons: [] });
});

test("the switch is off unless the variable is exactly true", () => {
  refused({ enabled: false }, /switched off/);
});

test("a person decides when the scan says so, or said nothing", () => {
  refused({ decision: { label: "needs-review", finished: true, wouldMerge: false, scannedSha: HEAD } }, /person has to decide/);
  refused({ decision: { label: "auto-merge", finished: true, wouldMerge: false, scannedSha: HEAD } }, /person has to decide/);
  refused({ decision: null }, /person has to decide/);
});

const withPr = (change) => ({ pr: { ...good().pr, ...change } });

// #322: the icon answered 503, nothing was checked, and an approval would have merged it.
test("a scan that did not finish stops every merge, and its card asks for no approval", () => {
  const decision = { label: "needs-review", finished: false, wouldMerge: false, scannedSha: HEAD };
  refused({ decision }, /did not finish/);
  refused({ decision, ownRelease: true, entries: ["tizenshelf"] }, /did not finish/);
  refused({ decision: { ...good().decision, finished: undefined } }, /did not finish/);
  const footer = cardFooter(mayMerge({ ...good(), decision }), HEAD, true);
  assert.match(footer, /The scan did not finish/);
  assert.doesNotMatch(footer, /person has to decide|Approve/);
  const checkRuns = [{ name: "required", status: "completed", conclusion: "success" }];
  assert.deepEqual(blockers({ approved: true, cleared: false, behind: false, checkRuns, card: "failure" }), [SCAN_UNFINISHED]);
  assert.match(cardFooter(mayMerge({ ...good(), decision: { ...decision, finished: true } }), HEAD, true), /person has to decide[^]*Approve/);
});

test("TizenShelf's own release that the owner deployed stands for his approval, and only that", () => {
  const release = { ownRelease: true, entries: ["tizenshelf"], enabled: false, decision: { label: "needs-review", finished: true, wouldMerge: false, scannedSha: HEAD } };
  assert.deepEqual(mayMerge({ ...good(), ...release }), { merge: true, ownRelease: true, reasons: [] });
  // Another app, or a second entry beside the store, is not the owner's release.
  refused({ ...release, entries: ["tizentube"] }, /switched off/);
  refused({ ...release, entries: ["tizenshelf", "tizentube"] }, /person has to decide/);
  // Every other check still holds.
  refused({ ...release, pr: { ...good().pr, userId: 78 } }, /not the update bot's/);
  refused({ ...release, virustotal: { status: "detected" } }, /VirusTotal engines flag/);
  refused({ ...release, watched: ["tizenshelf"] }, /still open/);
  refused({ ...release, currentHead: "b".repeat(40) }, /changed after it was scanned/);
  refused({ ...release, decision: null }, /record of the commit/);
});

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
  refused(withPr({ commits: [{ authorId: 77, committerId: 77, verified: false }] }), /signature GitHub verified/);
  refused(withPr({ commits: [{ authorId: 77, committerId: 77 }] }), /signature GitHub verified/);
});

test("the bot's commits through the API, committed by GitHub's web-flow and verified, merge", () => {
  // Pull request 158: author tizenshelf-update[bot] 363935857, committer web-flow 19864447, signature valid.
  const commits = [{ authorId: 363935857, committerId: 19864447, verified: true }];
  assert.deepEqual(mayMerge({ ...good(), botId: 363935857, ...withPr({ userId: 363935857, commits }) }), { merge: true, ownRelease: false, reasons: [] });
  refused({ botId: 363935857, ...withPr({ userId: 363935857, commits: [{ ...commits[0], verified: false }] }) }, /signature GitHub verified/);
  refused(withPr({ commits: [{ authorId: 19864447, committerId: 19864447, verified: true }] }), /Not every commit/);
});

test("a force-push after the scan stops the merge", () => {
  refused({ currentHead: "b".repeat(40) }, /changed after it was scanned/);
  refused({ decision: { label: "auto-merge", finished: true, wouldMerge: true, scannedSha: "c".repeat(40) } }, /does not match/);
  refused({ currentHead: undefined }, /unknown/);
  refused({ scannedHead: "main" }, /unknown/);
});

test("anything but entries, and a watched upstream, need a person", () => {
  refused({ onlyEntries: false }, /more than app entries/);
  refused({ entries: [] }, /more than app entries/);
  refused({ watched: ["tizentube"] }, /issue about tizentube is still open/);
  assert.equal(mayMerge({ ...good(), watched: ["other"] }).merge, true);
});

test("several doubts are all listed", () => {
  const result = mayMerge({ ...good(), enabled: false, ...withPr({ userId: 1 }), watched: ["tizentube"] });
  assert.equal(result.reasons.length, 3);
});

test("only the owner's latest review, approving exactly the head, counts", () => {
  const OWNER = 9;
  const other = "b".repeat(40);
  const review = (id, state, commit = HEAD) => ({ user: { id }, state, commit_id: commit });
  assert.equal(ownerApproved([review(OWNER, "APPROVED")], OWNER, HEAD), true);
  assert.equal(ownerApproved([review(OWNER, "APPROVED"), review(OWNER, "COMMENTED")], OWNER, HEAD), true);
  assert.equal(ownerApproved([review(77, "APPROVED")], OWNER, HEAD), false);
  assert.equal(ownerApproved([review(OWNER, "APPROVED", other)], OWNER, HEAD), false);
  assert.equal(ownerApproved([review(OWNER, "APPROVED"), review(OWNER, "CHANGES_REQUESTED")], OWNER, HEAD), false);
  assert.equal(ownerApproved([review(OWNER, "APPROVED"), review(OWNER, "DISMISSED")], OWNER, HEAD), false);
  assert.equal(ownerApproved([{ user: null, state: "APPROVED", commit_id: HEAD }], OWNER, HEAD), false);
  assert.equal(ownerApproved([], OWNER, HEAD), false);
  assert.equal(ownerApproved([review(OWNER, "APPROVED", "")], OWNER, ""), false);
});

test("a merge waits for every check and the review card; only the dynamic run may fail", () => {
  const ok = (name) => ({ name, status: "completed", conclusion: "success" });
  assert.deepEqual(mergeBlockers({ checkRuns: [ok("required"), ok("scan")], card: "success" }), []);
  assert.deepEqual(mergeBlockers({ checkRuns: [ok("scan")], card: "success" }), [
    "The check `required` has not run on this commit yet: the merge is tried again when it finishes.",
  ]);
  assert.deepEqual(
    mergeBlockers({ checkRuns: [ok("required"), { name: "dynamic", status: "completed", conclusion: "failure" }], card: "success" }),
    []
  );
  const reasons = mergeBlockers({
    checkRuns: [ok("required"), { name: "gate", status: "in_progress", conclusion: null }, { name: "y`ara\n", status: "completed", conclusion: "failure" }],
    card: undefined,
  });
  assert.deepEqual(reasons, [
    "The check `gate` has not finished: the merge is tried again when it finishes.",
    "The check `y ara ` did not pass: run it again, or push a fix, which is a new head and needs a new approval.",
    "No review card was posted for this commit yet: the merge is tried again when the scan reports.",
  ]);
  assert.deepEqual(mergeBlockers({ checkRuns: [], card: "success" }), [
    "No check has run on this commit yet: the merge is tried again when the checks finish.",
  ]);
});

// The card and the list of waits said "merges next" for an update the merge would not take.
test("what stops a merge: the approval, then a main that moved under a cleared update, then checks", () => {
  const done = { checkRuns: [{ name: "required", status: "completed", conclusion: "success" }], card: "success" };
  assert.deepEqual(blockers({ approved: false, cleared: false, behind: false, ...done }), [WAITS_FOR_OWNER]);
  assert.deepEqual(blockers({ approved: false, cleared: true, behind: true, ...done }), [MAIN_MOVED]);
  assert.deepEqual(blockers({ approved: true, cleared: false, behind: true, ...done }), []);
  assert.deepEqual(blockers({ approved: false, cleared: true, behind: false, ...done }), []);
  assert.match(blockers({ approved: true, cleared: false, behind: false, ...done, card: undefined })[0], /No review card/);
});

test("a VirusTotal detection, a failed lookup or none at all need a person", () => {
  refused({ virustotal: { status: "detected" } }, /VirusTotal engines flag/);
  refused({ virustotal: { status: "error" } }, /VirusTotal lookup failed/);
  refused({ virustotal: { status: "unknown" } }, /VirusTotal has no analysis/);
  refused({ virustotal: undefined }, /VirusTotal lookup failed/);
  assert.equal(mayMerge({ ...good(), virustotal: { status: "not-configured" } }).merge, true);
});

const update = () => ({
  pr: { userId: DEPENDABOT_ID, headRepo: "owner/catalog", headRef: "dependabot/github_actions/actions-1a2b", baseRef: "main" },
  repo: { fullName: "owner/catalog", defaultBranch: "main" },
  commits: [{ authorId: DEPENDABOT_ID, committerId: 19864447, verified: true }],
  files: [".github/workflows/check.yml", ".github/actions/setup/action.yml"],
  checkRuns: [
    { name: "required", status: "completed", conclusion: "success" },
    { name: "dynamic", status: "completed", conclusion: "skipped" },
  ],
});
const unclean = (change, pattern) => {
  const reasons = dependabotBlockers({ ...update(), ...change });
  assert.ok(reasons.some((reason) => pattern.test(reason)), reasons.join(" | "));
};

test("a clean Dependabot update of the actions merges without a review", () => {
  assert.deepEqual(dependabotBlockers(update()), []);
});

test("a commit by anyone else on a Dependabot branch needs a review", () => {
  const pushed = { commits: [...update().commits, { authorId: 9, committerId: 9, verified: true }] };
  unclean(pushed, /authored and committed by Dependabot/);
  unclean({ commits: [{ authorId: DEPENDABOT_ID, committerId: 9, verified: true }] }, /authored and committed by Dependabot/);
  unclean({ commits: [{ ...update().commits[0], verified: false }] }, /signature GitHub verified/);
  unclean({ commits: [] }, /authored and committed by Dependabot/);
});

test("only Dependabot's action branches of this repository, into the default branch", () => {
  unclean({ pr: { ...update().pr, userId: 77 } }, /not Dependabot's/);
  unclean({ pr: { ...update().pr, headRef: "dependabot/npm_and_yarn/x" } }, /action update branches/);
  unclean({ pr: { ...update().pr, headRepo: "fork/catalog" } }, /action update branches/);
  unclean({ pr: { ...update().pr, baseRef: "gh-pages" } }, /default branch/);
});

test("a change outside workflow and action files needs a review", () => {
  unclean({ files: [".github/workflows/check.yml", "scripts/merge-pr.js"] }, /more than workflow and action files/);
  unclean({ files: [".github/dependabot.yml"] }, /more than workflow and action files/);
  unclean({ files: [] }, /more than workflow and action files/);
});

test("every check must have passed, the dynamic run too, and the required one must be there", () => {
  const failed = { name: "dynamic", status: "completed", conclusion: "failure" };
  unclean({ checkRuns: [update().checkRuns[0], failed] }, /`dynamic` did not pass/);
  const running = { name: "scan", status: "in_progress", conclusion: null };
  assert.equal(checksPending([update().checkRuns[0], running]), true);
  assert.equal(checksPending([update().checkRuns[1]]), true);
  assert.equal(checksPending(update().checkRuns), false);
  unclean({ checkRuns: [] }, /has finished/);
});
