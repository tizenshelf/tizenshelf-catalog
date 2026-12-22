// Run with: node --test scripts/*.test.js
"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { openIssues } = require("./watch.js");

async function run(report, yesterday, open = []) {
  const calls = [];
  const github = {
    paginate: async () => open,
    rest: { issues: {
      listForRepo: {},
      create: async ({ title, body, labels }) => calls.push(["create", title, labels, body]),
      update: async ({ issue_number, body }) => calls.push(["update", issue_number, body]),
    } },
  };
  await openIssues({ github, context: { repo: { owner: "o", repo: "r" } }, core: { info() {} }, report, yesterday });
  return calls;
}

test("a changed upstream opens one issue, and a changed body updates it", async () => {
  const report = { changed: [{ id: "one-app", changes: ["The owner `was` 1,\nnow 2"] }, { id: "../x", changes: ["y"] }], unreachable: [] };
  const [[kind, title, labels, body], ...more] = await run(report, null);
  assert.deepEqual([kind, title, labels, more], ["create", "upstream-changed: one-app", ["upstream-changed"], []]);
  assert.match(body, /^- `The owner  was  1, now 2`$/m);
  assert.deepEqual(await run(report, null, [{ number: 3, title, body }]), []);
  assert.deepEqual((await run(report, null, [{ number: 3, title, body: "old" }]))[0].slice(0, 2), ["update", 3]);
});

test("a release that is gone two days in a row opens the same kind of issue; one day does not", async () => {
  const report = { changed: [], unreachable: ["gone-app", "new-outage"] };
  assert.deepEqual(await run(report, null), []);
  const calls = await run(report, { changed: [], unreachable: ["gone-app", "back-again"] });
  assert.deepEqual(calls.map(([kind, title]) => [kind, title]), [["create", "upstream-changed: gone-app"]]);
  assert.match(calls[0][3], /for two days/);
});
