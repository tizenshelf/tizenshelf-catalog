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
