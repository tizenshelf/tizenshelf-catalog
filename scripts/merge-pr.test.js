// Run with: node --test scripts/*.test.js
"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { tryMerge, tryDependabot } = require("./merge-pr.js");

const HEAD = "a".repeat(40);
const BASE = "b".repeat(40);
const OWNER = 9;

// A stand-in for github-script's client: answers from `state`, records what was written.
function fake(state) {
  const calls = [];
  const record = (name) => async (args) => {
    calls.push([name, args]);
    if (name === "merge" && state.refuse) throw Object.assign(new Error("no"), { status: 405, response: { data: { message: "Base `branch`\nwas modified" } } });
    return { data: {} };
  };
  const lists = new Map();
  const github = {
    paginate: async (method) => lists.get(method),
    rest: {
      pulls: {
        get: async () => ({ data: { state: "open", base: { ref: "main" }, head: { sha: HEAD } } }),
        listReviews: {},
        merge: record("merge"),
      },
      git: { getRef: async () => ({ data: { object: { sha: state.main ?? BASE } } }) },
      checks: { listForRef: {} },
      repos: { listCommitStatusesForRef: {} },
      issues: {
        listComments: {},
        createComment: record("comment"),
        updateComment: record("comment"),
        removeLabel: record("unlabel"),
        addLabels: record("label"),
      },
    },
  };
  lists.set(github.rest.pulls.listReviews, state.reviews ?? []);
  lists.set(github.rest.checks.listForRef, state.checks ?? [{ name: "scan", status: "completed", conclusion: "success" }]);
  lists.set(github.rest.repos.listCommitStatusesForRef, [{ context: "review-card", state: state.card ?? "success" }]);
  lists.set(github.rest.issues.listComments, []);
  const context = { repo: { owner: "o", repo: "r" }, payload: { repository: { default_branch: "main", owner: { id: 999 } } } };
  const core = { info() {}, warning() {} };
  return {
    calls,
    parts: { calls, github, context, core },
    run: (extra = {}) => tryMerge({ github, context, core, pullNumber: 4, ownerId: OWNER, ...extra }),
  };
}
const approval = { user: { id: OWNER }, state: "APPROVED", commit_id: HEAD };
const names = (calls) => calls.map(([name]) => name);

test("the owner's approval of the head merges it, pinned to that head, by rebase", async () => {
  const { calls, run } = fake({ reviews: [approval] });
  await run();
  assert.deepEqual(calls, [["merge", { owner: "o", repo: "r", pull_number: 4, sha: HEAD, merge_method: "rebase" }]]);
});

test("without an approval nothing is written; the bot's yes merges only on the scanned main", async () => {
  const none = fake({});
  await none.run();
  assert.deepEqual(none.calls, []);
  const bot = fake({});
  await bot.run({ bot: { scannedHead: HEAD, scannedBase: BASE } });
  assert.deepEqual(names(bot.calls), ["merge"]);
  // A cleared update that GitHub refuses (a ruleset that wants a review) says so on the pull request.
  const refused = fake({ refuse: true });
  await refused.run({ bot: { scannedHead: HEAD, scannedBase: BASE } });
  assert.deepEqual(names(refused.calls), ["merge", "unlabel", "label", "comment"]);
  assert.match(refused.calls[3][1].body, new RegExp(`Every check passed, not merged\\*\\* \\(head ${HEAD}\\)[^]*refused the merge \\(405\\)`));
  // Main moved: the update bot makes it again on main; the label must not ask for a person.
  const moved = fake({ main: "c".repeat(40) });
  await moved.run({ bot: { scannedHead: HEAD, scannedBase: BASE } });
  assert.deepEqual(names(moved.calls), []);
  const rescanned = fake({});
  await rescanned.run({ bot: { scannedHead: "c".repeat(40), scannedBase: BASE } });
  assert.deepEqual(names(rescanned.calls), ["unlabel", "label"]);
});

test("an approved change that cannot merge says why on the pull request", async () => {
  const pending = fake({ reviews: [approval], card: "pending" });
  await pending.run();
  assert.deepEqual(names(pending.calls), ["comment"]);
  assert.match(pending.calls[0][1].body, /No review card was posted/);
  const refused = fake({ reviews: [approval], refuse: true });
  await refused.run();
  assert.deepEqual(names(refused.calls), ["merge", "comment"]);
  assert.match(refused.calls[1][1].body, /GitHub refused the merge \(405\): `Base  branch was modified`/);
});

test("an organization's repository takes the owner's id from the workflow, not the repository", async () => {
  // The repository's owner (999 above) is the organization; only OWNER's approval counts.
  const { calls, run } = fake({ reviews: [{ ...approval, user: { id: 999 } }] });
  await run();
  assert.equal(names(calls).includes("merge"), false);
  await assert.rejects(run({ ownerId: NaN }), /numeric id is not set/);
});

// A stand-in for a Dependabot update: clean unless `state` says otherwise.
function dependabot(state = {}) {
  const { calls, github, context, core } = fake(state).parts;
  const commit = { author: { id: 49699333 }, committer: { id: 19864447 }, commit: { verification: { verified: true }, committer: { date: "2026-12-16T10:00:00Z" } } };
  github.rest.pulls.get = async () => ({
    data: {
      state: "open", user: { id: 49699333 }, head: { sha: HEAD, ref: "dependabot/github_actions/actions-1", repo: { full_name: "o/r" } },
      base: { ref: "main", repo: { default_branch: "main" } },
    },
  });
  github.rest.pulls.listCommits = {};
  github.rest.pulls.listFiles = {};
  github.rest.repos.compareCommitsWithBasehead = async () => ({ data: { behind_by: state.behind ?? 0 } });
  const lists = new Map([
    [github.rest.checks.listForRef, state.checks ?? [{ name: "required", status: "completed", conclusion: "success" }]],
    [github.rest.pulls.listCommits, state.commits ?? [commit]],
    [github.rest.pulls.listFiles, [{ filename: state.file ?? ".github/workflows/check.yml" }]],
    [github.rest.issues.listComments, state.comments ?? []],
  ]);
  github.paginate = async (method) => lists.get(method);
  return { calls, run: () => tryDependabot({ github, context, core, pullNumber: 4 }) };
}

test("a clean Dependabot update merges by rebase at its head, with no review", async () => {
  const { calls, run } = dependabot();
  await run();
  assert.deepEqual(calls, [["merge", { owner: "o", repo: "r", pull_number: 4, sha: HEAD, merge_method: "rebase" }]]);
});

test("a clean update behind main asks Dependabot to rebase, once per head", async () => {
  const behind = dependabot({ behind: 3 });
  await behind.run();
  assert.deepEqual(behind.calls, [["comment", { owner: "o", repo: "r", issue_number: 4, body: "@dependabot rebase" }]]);
  const asked = dependabot({ behind: 3, comments: [{ body: "@dependabot rebase", created_at: "2026-12-16T11:00:00Z" }] });
  await asked.run();
  assert.deepEqual(asked.calls, []);
});

test("an update with a commit by someone else waits for a person and says why", async () => {
  const other = { author: { id: 9 }, committer: { id: 9 }, commit: { verification: { verified: true }, committer: { date: "2026-12-16T10:00:00Z" } } };
  const { calls, run } = dependabot({ commits: [other] });
  await run();
  assert.deepEqual(names(calls), ["unlabel", "label", "comment"]);
  assert.match(calls[2][1].body, /Not merged without a review[^]*authored and committed by Dependabot/);
});

test("an update whose checks still run is left alone", async () => {
  const { calls, run } = dependabot({ checks: [{ name: "required", status: "queued", conclusion: null }] });
  await run();
  assert.deepEqual(calls, []);
});
