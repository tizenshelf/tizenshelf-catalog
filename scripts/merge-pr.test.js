// Run with: node --test scripts/*.test.js
"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { tryMerge } = require("./merge-pr.js");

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
  return { calls, run: (extra = {}) => tryMerge({ github, context, core, pullNumber: 4, ownerId: OWNER, ...extra }) };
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
