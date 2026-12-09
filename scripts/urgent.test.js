// Run with: node --test scripts/*.test.js
"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { ownerMark, checkEntry, markUrgent } = require("./urgent.js");

const OWNER = 9;
const OTHER = 7;
const BOT = 5;
const LABEL = [{ name: "urgent" }];
const labeled = (id) => ({ event: "labeled", label: { name: "urgent" }, actor: { id } });
const comment = (id, body) => ({ user: { id, login: id === OWNER ? "owner" : "someone" }, body });
const mark = (events, comments, labels = LABEL) => ownerMark({ labels, events, comments, ownerId: OWNER });
const ENTRY = { id: "nuvio", source: { type: "github-release", tag: "1.5.6" } };

test("the owner's label and comment give the urgent field of the listed version", () => {
  const said = mark([labeled(OWNER)], [comment(OWNER, "Urgent: Fixes a problem that shows your password.\n")]);
  assert.deepEqual(said, { reason: "Fixes a problem that shows your password.", by: "owner" });
  const entry = { ...ENTRY, urgent: { version: "1.5.6", reason: said.reason } };
  assert.equal(checkEntry(entry, said), null);
  const npm = { source: { type: "npm", version: "2.0.0" }, urgent: { version: "2.0.0", reason: said.reason } };
  assert.equal(checkEntry(npm, said), null);
});

test("a label set by someone else does not count", () => {
  assert.match(mark([labeled(OTHER)], [comment(OWNER, "Urgent: fix")]).error, /did not set the urgent label/);
  // The last one to set it counts: the owner's label taken off and set again by someone else.
  assert.match(mark([labeled(OWNER), labeled(OTHER)], [comment(OWNER, "Urgent: fix")]).error, /did not set/);
  assert.match(mark([labeled(OWNER)], [comment(OWNER, "Urgent: fix")], []).error, /no urgent label/);
});

test("a comment by someone else does not count", () => {
  assert.match(mark([labeled(OWNER)], [comment(OTHER, "Urgent: fix")]).error, /has not commented/);
});

test("a reason over 120 characters, with a line break or with markup is refused", () => {
  assert.match(mark([labeled(OWNER)], [comment(OWNER, `Urgent: ${"x".repeat(121)}`)]).error, /longer than 120/);
  assert.deepEqual(mark([labeled(OWNER)], [comment(OWNER, `Urgent: ${"x".repeat(120)}`)]).reason, "x".repeat(120));
  assert.match(mark([labeled(OWNER)], [comment(OWNER, "Urgent: one\nsecond line")]).error, /more than one line/);
  assert.match(mark([labeled(OWNER)], [comment(OWNER, "Urgent: one\r\n")]).reason, /^one$/);
  assert.match(mark([labeled(OWNER)], [comment(OWNER, "Urgent: <b>fix</b>")]).error, /not plain text/);
  assert.match(mark([labeled(OWNER)], [comment(OWNER, "Urgent: ")]).error, /empty/);
});

test("the label without a comment is not enough", () => {
  assert.match(mark([labeled(OWNER)], []).error, /has not commented/);
  assert.match(mark([labeled(OWNER)], [comment(OWNER, "This is urgent: fix")]).error, /has not commented/);
});

test("the bot's own urgent field fails the check", () => {
  const entry = { ...ENTRY, urgent: { version: "1.5.6", reason: "Says the bot." } };
  assert.match(checkEntry(entry, mark([], [])), /did not set the urgent label/);
  // With the owner's mark, the field must say exactly that, of exactly the listed version.
  const said = mark([labeled(OWNER)], [comment(OWNER, "Urgent: fix")]);
  assert.match(checkEntry(entry, said), /is not/);
  assert.match(checkEntry({ ...ENTRY, urgent: { version: "1.5.5", reason: "fix" } }, said), /is not/);
  assert.match(checkEntry({ ...ENTRY, urgent: { version: "1.5.6", reason: "fix", x: 1 } }, said), /is not/);
});

// A stand-in for github-script's clients.
function fake({ user = BOT, events = [labeled(OWNER)], comments = [comment(OWNER, "Urgent: fix")], entry = ENTRY } = {}) {
  const writes = [];
  const lists = new Map();
  const github = {
    paginate: async (method) => lists.get(method),
    rest: {
      pulls: {
        get: async () => ({
          data: {
            state: "open",
            user: { id: user },
            labels: LABEL,
            head: { sha: "a".repeat(40), ref: "bump/nuvio-1.5.6", repo: { full_name: "o/catalog" } },
            base: { ref: "main" },
          },
        }),
        listFiles: {},
      },
      issues: { listEvents: {}, listComments: {} },
      repos: {
        getContent: async () => ({
          data: { sha: "f".repeat(40), content: Buffer.from(JSON.stringify(entry)).toString("base64") },
        }),
      },
    },
  };
  lists.set(github.rest.issues.listEvents, events);
  lists.set(github.rest.issues.listComments, comments);
  lists.set(github.rest.pulls.listFiles, [{ filename: "apps/nuvio.json", status: "modified" }]);
  const writer = { rest: { repos: { createOrUpdateFileContents: async (args) => writes.push(args) } } };
  const notes = [];
  const core = { notice: (line) => notes.push(line), info: () => {} };
  const context = { repo: { owner: "o", repo: "catalog" }, payload: { repository: { full_name: "o/catalog", default_branch: "main" } } };
  const run = () => markUrgent({ github, writer, context, core, pullNumber: 3, ownerId: OWNER, botId: BOT });
  return { run, writes, notes };
}

test("the workflow writes the field on the bot's branch, once", async () => {
  const { run, writes } = fake();
  await run();
  assert.equal(writes.length, 1);
  assert.equal(writes[0].branch, "bump/nuvio-1.5.6");
  assert.equal(writes[0].sha, "f".repeat(40));
  const written = JSON.parse(Buffer.from(writes[0].content, "base64").toString("utf8"));
  assert.deepEqual(written.urgent, { version: "1.5.6", reason: "fix" });
  const again = fake({ entry: written });
  await again.run();
  assert.equal(again.writes.length, 0);
});

test("the workflow writes nothing without the owner's mark or on a person's pull request", async () => {
  const unmarked = fake({ comments: [comment(OTHER, "Urgent: fix")] });
  await unmarked.run();
  assert.equal(unmarked.writes.length, 0);
  assert.match(unmarked.notes[0], /not marked urgent/);
  const person = fake({ user: OTHER });
  await person.run();
  assert.equal(person.writes.length, 0);
  assert.match(person.notes[0], /not an open update/);
});
