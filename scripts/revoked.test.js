// Run with: node --test scripts/*.test.js
"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { listedRevoked } = require("./revoked.js");

// The tools' own rule decides (isRevoked in tizenshelf's packages/core); this stand-in is one name.
const isRevoked = (entry, version, list) => list.revoked.includes(`${entry.id} ${version}`);

test("an entry that still lists a revoked version is named, with what to do", () => {
  const entries = [
    { id: "bad-app", source: { type: "github-release", tag: "v2" } },
    { id: "bad-package", source: { type: "npm", version: "1.0.0" } },
    { id: "moved-on", source: { type: "github-tag", tag: "v3" } },
  ];
  const list = { revoked: ["bad-app v2", "bad-package 1.0.0", "moved-on v2"] };
  assert.deepEqual(listedRevoked(entries, list, isRevoked), [
    "apps/bad-app.json lists v2, which is revoked. In this same pull request, move the entry to another version or remove its file.",
    "apps/bad-package.json lists 1.0.0, which is revoked. In this same pull request, move the entry to another version or remove its file.",
  ]);
});
