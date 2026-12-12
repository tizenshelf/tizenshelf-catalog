// Run with: node --test scripts/
"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { validBranch, cleanTitle, body } = require("./propose.js");

test("a branch name with shell or ref tricks is refused", () => {
  for (const name of ["a;b", "../x", "refs/heads/main", "bot/x", "main", "gh-pages", "a..b", "A", "-x",
    "x/", "a//b", "x.lock", "a b", "$(id)", "", "a".repeat(82), undefined]) {
    assert.equal(validBranch(name), false, String(name));
  }
});

test("an ordinary branch name passes", () => {
  for (const name of ["ci/propose", "feat/app-pictures", "bump.v0.7.0"]) assert.equal(validBranch(name), true, name);
});

test("the title is one line of at most 60 characters", () => {
  assert.equal(cleanTitle("feat(apps): add x\n\nrest\u0007"), "feat(apps): add x rest");
  assert.equal(cleanTitle("y".repeat(100)).length, 60);
  assert.equal(cleanTitle(undefined), "");
});

test("the body names only the commit id", () => {
  assert.match(body("a".repeat(40)), /Head commit: a{40}/);
  assert.throws(() => body("main"));
});

// After a push the maintainer had to run propose again by hand, or the pull request showed an old
// head. pushed.yml signals every branch push; propose.yml (from main) offers the new head.
test("a push to an offered branch reaches propose, a push of the bot's own branches does not", () => {
  const fs = require("node:fs");
  const read = (name) => fs.readFileSync(`${__dirname}/../.github/workflows/${name}`, "utf8");
  const pushed = read("pushed.yml");
  assert.match(pushed, /^name: pushed$/m);
  for (const branch of ["main", "gh-pages", '"bot/\\*\\*"', '"bump/\\*\\*"']) {
    assert.match(pushed, new RegExp(`branches-ignore: \\[.*${branch}`), branch);
  }
  assert.match(read("propose.yml"), /workflow_run:.*\n\s+workflows: \[pushed\]/);
});
