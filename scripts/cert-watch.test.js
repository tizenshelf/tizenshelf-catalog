// Run with: node --test scripts/
"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const fixture = require("./fixtures/ct-leaves.json");
const { subjectPattern, sanUris, leafCertificate, claimed, problem, unseen, watch } = require("./cert-watch.js");

const REPO = "tizenshelf/tizenshelf-catalog";
const RUN = fixture.run;
const OURS = fixture.ours.leaf_input;

/** The recorded leaf with `from` replaced by `to` (same length, so the DER stays whole). */
function edited(from, to) {
  assert.equal(from.length, to.length);
  const leaf = Buffer.from(OURS, "base64");
  let at = leaf.indexOf(from);
  assert.ok(at >= 0, from);
  for (; at >= 0; at = leaf.indexOf(from, at + 1)) leaf.write(to, at);
  return leaf.toString("base64");
}

test("the recorded certificate reads as the publish run it came from", () => {
  const { timestamp, der } = leafCertificate(OURS);
  assert.equal(timestamp, 1796467953870);
  assert.deepEqual(sanUris(der), [`https://github.com/${REPO}/.github/workflows/publish.yml@refs/heads/main`]);
  const [cert] = claimed([OURS], fixture.ours.index, REPO);
  assert.deepEqual(cert, {
    index: fixture.ours.index,
    timestamp,
    san: `https://github.com/${REPO}/.github/workflows/publish.yml@refs/heads/main`,
    runUri: `https://github.com/${REPO}/actions/runs/${RUN.id}/attempts/1`,
    commit: RUN.head_sha
  });
  assert.equal(problem(cert, RUN, REPO), null);
});

test("only the identities a TV trusts are claimed", () => {
  assert.equal(claimed([OURS], 0, "someone/else").length, 0);
  // Another workflow of the repository, or another branch, is not a catalog signer.
  assert.equal(claimed([edited("publish.yml@", "scanner.yml@")], 0, REPO).length, 0);
  assert.equal(claimed([edited("@refs/heads/main", "@refs/heads/maim")], 0, REPO).length, 0);
  assert.match(`https://github.com/${REPO}/.github/workflows/timestamp.yml@refs/heads/main`, new RegExp(subjectPattern(REPO)));
});

test("a certificate that no signing run of ours explains is a problem", () => {
  const [cert] = claimed([OURS], 1, REPO);
  assert.equal(problem(cert, null, REPO), `names run ${RUN.id}, which this repository does not have`);
  assert.equal(problem(cert, { ...RUN, path: ".github/workflows/scan.yml" }, REPO), "was made by .github/workflows/scan.yml");
  assert.equal(problem(cert, { ...RUN, head_branch: "evil" }, REPO), "was made on evil");
  assert.match(problem(cert, { ...RUN, head_sha: "0".repeat(40) }, REPO), /^names commit f0723136/);
  assert.match(problem(cert, { ...RUN, created_at: "2026-12-05T12:00:00Z", updated_at: "2026-12-05T12:01:00Z" }, REPO), /issued outside run/);
  // A run started again keeps the certificates of its first attempt.
  assert.equal(problem(cert, { ...RUN, run_started_at: "2026-12-05T12:00:00Z", updated_at: "2026-12-05T12:01:00Z" }, REPO), null);
  assert.equal(problem({ ...cert, runUri: null }, RUN, REPO), "names no workflow run");
  assert.equal(problem({ ...cert, runUri: "https://github.com/evil/fork/actions/runs/1" }, RUN, REPO), "was made by a run of evil/fork");
});

test("a timestamp run inside the part read must show up in it", () => {
  const run = (id, start, end, conclusion = "success") => ({ id, run_started_at: start, updated_at: end, conclusion });
  const runs = [
    run(1, "2026-12-05T03:17:10Z", "2026-12-05T03:19:00Z"),
    run(2, "2026-12-05T03:20:00Z", "2026-12-05T03:21:00Z"),
    run(3, "2026-12-05T03:22:00Z", "2026-12-05T03:23:00Z", "failure"),
    run(4, "2026-12-05T02:00:00Z", "2026-12-05T03:19:00Z")
  ];
  const from = Date.parse("2026-12-05T03:00:00Z");
  const to = Date.parse("2026-12-05T04:00:00Z");
  assert.deepEqual(unseen(runs, new Set(["1"]), from, to).map((r) => r.id), [2]);
});

/** A log of `size` entries: the recorded certificate at `oursAt`, padding elsewhere. */
function fakeIo({ size, oursAt, run = RUN, timestampRuns = [], failAt = null, head = Number.MAX_SAFE_INTEGER }) {
  const pad = edited("tizenshelf/tizenshelf-catalog/.github", "xizenshelf/tizenshelf-catalog/.github");
  const saved = [];
  const io = {
    repo: REPO,
    requests: 0,
    ct: async (path) => {
      if (path === "/ct/v1/get-sth") return { tree_size: size, timestamp: head };
      io.requests++;
      const [, start, end] = /start=(\d+)&end=(\d+)/.exec(path).map(Number);
      if (failAt !== null && start <= failAt && failAt <= end) throw new Error("ctfe answered 503");
      // The log serves at most 300 per request, as the real one caps its answers.
      const last = Math.min(end, start + 299);
      const entries = [];
      for (let i = start; i <= last; i++) entries.push({ leaf_input: i === oursAt ? OURS : pad });
      return { entries };
    },
    run: async (id) => (String(id) === String(run && run.id) ? run : null),
    timestampRuns: async () => timestampRuns,
    save: (next) => saved.push(next)
  };
  return { io, saved };
}

test("the watch reads to the end of the log and saves after every batch", async () => {
  const { io, saved } = fakeIo({ size: 2600, oursAt: 2100 });
  const result = await watch(io, { start: "100", now: () => 1796467953870 + 60000 });
  assert.equal(result.ok, true, result.lines.join("\n"));
  assert.deepEqual(saved, [100, 600, 1100, 1600, 2100, 2600]);
  assert.match(result.lines[0], /^Read log entries 100 to 2599 \(2500\); 1 certificate\(s\) for the identity, all from our runs; 0 left/);
});

test("an unexplained certificate stops the watch before its batch, every time", async () => {
  const { io, saved } = fakeIo({ size: 2600, oursAt: 2100, run: null });
  const result = await watch(io, { start: "100", now: () => 0 });
  assert.equal(result.ok, false);
  assert.match(result.lines[0], new RegExp(`^Log entry 2100 \\(.*publish\\.yml@refs/heads/main\\) names run ${RUN.id}, which`));
  assert.match(result.lines[1], /checkpoint stays at 2100/);
  assert.deepEqual(saved, [100, 600, 1100, 1600, 2100]);
});

test("a timestamp run the log does not show fails the watch", async () => {
  const timestampRuns = [{ id: 9, conclusion: "success", run_started_at: "2026-12-05T10:52:33.870Z", updated_at: "2026-12-05T10:52:33.870Z" }];
  const { io, saved } = fakeIo({ size: 600, oursAt: 100, timestampRuns });
  const result = await watch(io, { start: "0", now: () => 1796467953870 });
  assert.equal(result.ok, false);
  assert.match(result.lines[0], /no certificate for timestamp\.yml run\(s\) 9/);
  assert.equal(saved.at(-1), 0, "the next run reads the same part again");
});

test("a log that stopped growing fails the watch", async () => {
  const now = () => 1796467953870;
  const at = (hours) => fakeIo({ size: 600, oursAt: -1, head: now() - hours * 3600000 }).io;
  assert.equal((await watch(at(1), { start: "600", now })).ok, true);
  const stopped = await watch(at(7), { start: "600", now });
  assert.equal(stopped.ok, false);
  assert.match(stopped.lines[0], /has not grown for 7\.0 hours/);
});

test("a log that cannot be read, a bad checkpoint or a watch far behind fail loudly", async () => {
  await assert.rejects(watch(fakeIo({ size: 600, oursAt: -1, failAt: 300 }).io, { start: "0", now: () => 0 }), /503/);
  await assert.rejects(watch(fakeIo({ size: 600, oursAt: -1 }).io, { start: "700", now: () => 0 }), /not an index/);
  // "now" starts at the end: nothing to read yet.
  const begun = fakeIo({ size: 600, oursAt: -1 });
  const fresh = await watch(begun.io, { start: "now", now: () => 0 });
  assert.deepEqual([fresh.ok, fresh.next], [true, 600]);
  assert.deepEqual(begun.saved, [600], "the next run starts where this one began");
  // Out of time with entries left, and the last one read seven hours old.
  const { io } = fakeIo({ size: 5000, oursAt: 100 });
  let clock = 1796467953870 + 7 * 3600000;
  const behind = await watch(io, { start: "0", now: () => clock++, budgetMs: 2 });
  assert.equal(behind.ok, false);
  assert.match(behind.lines.at(-1), /more than 6 hours behind/);
});
