// Run with: node --test scripts/*.test.js
"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { approvedByOwner, approvedCommits } = require("./approvals.js");

const OWNER = 9;
const HEAD = "a".repeat(40);
const facts = { ownerId: OWNER, repositoryId: 5, branch: "main" };
const review = (id, state = "APPROVED", oid = HEAD) => ({
  state,
  author: id === null ? null : { databaseId: id },
  commit: { oid },
});
// A pull request the bot merged, without a review (an App has no databaseId in the answer).
const pull = (fields = {}, ...reviews) => ({
  merged: true,
  baseRefName: "main",
  headRefOid: HEAD,
  baseRepository: { databaseId: 5 },
  mergedBy: {},
  reviews: { nodes: reviews },
  ...fields,
});
const byOwner = { mergedBy: { databaseId: OWNER } };

test("a pull request the owner merged, or approved at its head, is approved", () => {
  assert.equal(approvedByOwner([pull(byOwner)], facts), true);
  assert.equal(approvedByOwner([pull({}, review(OWNER))], facts), true);
  assert.equal(approvedByOwner([pull({}, review(OWNER, "CHANGES_REQUESTED"), review(OWNER))], facts), true);
});

test("anything else is not", () => {
  for (const [why, pulls] of [
    ["no pull request", []],
    ["merged by the bot", [pull()]],
    ["merged by nobody GitHub still knows", [pull({ mergedBy: null })]],
    ["merged by another person", [pull({ mergedBy: { databaseId: 8 } })]],
    ["another person's approval", [pull({}, review(8))]],
    ["an App's approval", [pull({}, review(undefined), review(null))]],
    ["an approval of an earlier head", [pull({}, review(OWNER, "APPROVED", "b".repeat(40)))]],
    ["an approval taken back", [pull({}, review(OWNER), review(OWNER, "CHANGES_REQUESTED"))]],
    ["a dismissed approval", [pull({}, review(OWNER, "DISMISSED"))]],
    ["an approved one that did not merge", [pull({ ...byOwner, merged: false })]],
    ["merged into another branch", [pull({ ...byOwner, baseRefName: "topic" })]],
    ["merged in a fork", [pull({ ...byOwner, baseRepository: { databaseId: 6 } })]],
    ["one of two not approved", [pull(byOwner), pull()]],
  ]) {
    assert.equal(approvedByOwner(pulls, facts), false, why);
  }
});

test("every page of the history is read, and the query names nothing a pull request writes", async () => {
  const node = (oid, ...nodes) => ({ oid, associatedPullRequests: { nodes } });
  const pages = {
    first: { nodes: [node("c1", pull(byOwner)), node("c2", pull())], pageInfo: { hasNextPage: true, endCursor: "x" } },
    x: { nodes: [node("c3", pull({}, review(OWNER)))], pageInfo: { hasNextPage: false } },
  };
  const github = {
    graphql: async (query, { sha, after }) => {
      assert.equal(sha, HEAD);
      for (const field of ["message", "email", "committer", "title", "body", "login"]) assert.ok(!query.includes(field));
      return { repository: { databaseId: 5, object: { history: pages[after ?? "first"] } } };
    },
  };
  const ask = { github, owner: "o", repo: "r", sha: HEAD, branch: "main" };
  assert.deepEqual(await approvedCommits({ ...ask, ownerId: OWNER }), ["c1", "c3"]);
  for (const ownerId of [undefined, NaN, 0]) await assert.rejects(approvedCommits({ ...ask, ownerId }));
});
