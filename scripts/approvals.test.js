// Run with: node --test scripts/*.test.js
"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { approvedByOwner, approvedCommits, ownReleaseDeployed } = require("./approvals.js");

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
    rest: { repos: { getCommit: async () => ({ data: { files: [{ filename: "apps/jellyfin.json" }] } }) } },
  };
  const ask = { github, owner: "o", repo: "r", sha: HEAD, branch: "main", attest: async () => null };
  assert.deepEqual(await approvedCommits({ ...ask, ownerId: OWNER }), ["c1", "c3"]);
  for (const ownerId of [undefined, NaN, 0]) await assert.rejects(approvedCommits({ ...ask, ownerId }));
});

// TizenShelf's own release, as the bot merged v0.10.1: no review, one entry changed.
const TAG = "v0.10.1";
const ASSET = "tizenshelf-store-unsigned.wgt";
const SHA = "f".repeat(64);
const URL = `https://github.com/tizenshelf/tizenshelf/releases/download/${TAG}/${ASSET}`;
const RUN = 48200000000;
const provenance = (cert = {}) => [
  {
    verificationResult: {
      signature: {
        certificate: {
          runInvocationURI: `https://github.com/tizenshelf/tizenshelf/actions/runs/${RUN}/attempts/1`,
          sourceRepositoryRef: `refs/tags/${TAG}`,
          buildSignerURI: `https://github.com/tizenshelf/tizenshelf/.github/workflows/release.yml@refs/tags/${TAG}`,
          buildTrigger: "push",
          sourceRepositoryURI: "https://github.com/tizenshelf/tizenshelf",
          ...cert,
        },
      },
      statement: { subject: [{ name: ASSET, digest: { sha256: SHA } }] },
    },
  },
];
const deployed = (id = OWNER) => [{ state: "approved", user: { id }, environments: [{ name: "release" }] }];
const release = ({ files = ["apps/tizenshelf.json"], url = URL, sha256 = SHA, attestation = provenance(), approvals = deployed() } = {}) => {
  const seen = [];
  const entry = Buffer.from(JSON.stringify({ id: "tizenshelf", artifact: { url, sha256 } })).toString("base64");
  const github = {
    rest: {
      repos: {
        getCommit: async () => ({ data: { files: files.map((filename) => ({ filename })) } }),
        getContent: async ({ path, ref }) => {
          assert.equal(path, "apps/tizenshelf.json");
          assert.match(ref, /^c[1-3]$/);
          return { data: { content: entry } };
        },
      },
    },
    request: async (route, { owner, repo, run_id }) => {
      assert.deepEqual([owner, repo, run_id], ["tizenshelf", "tizenshelf", RUN]);
      return { data: approvals };
    },
  };
  const attest = async (asked) => {
    seen.push(asked);
    return attestation;
  };
  return { github, attest, owner: "o", repo: "r", oid: "c1", ownerId: OWNER, seen };
};

test("an own release the owner deployed counts as approved, re-checked from the entry", async () => {
  const facts = release();
  assert.equal(await ownReleaseDeployed(facts), true);
  assert.deepEqual(facts.seen, [{ url: URL, tag: TAG, asset: ASSET, sha256: SHA }]);
  // In the history: the bot merged each with no review. Asked for: c3, still on its way to the TVs,
  // and c2, the newest that every TV has.
  const now = Date.parse("2026-12-22T12:00:00Z");
  const node = (oid, committedDate) => ({ oid, committedDate, associatedPullRequests: { nodes: [pull()] } });
  const github = {
    ...facts.github,
    graphql: async () => ({
      repository: { databaseId: 5, object: { history: { nodes: [node("c3", "2026-12-19T12:00:01Z"), node("c2", "2026-12-19T12:00:00Z"), node("c1", "2026-12-18T12:00:00Z")], pageInfo: { hasNextPage: false } } } },
    }),
  };
  const ask = { github, attest: facts.attest, owner: "o", repo: "r", sha: HEAD, branch: "main", ownerId: OWNER, since: "s", now };
  assert.deepEqual(await approvedCommits(ask), ["c3", "c2"]);
  assert.equal(facts.seen.length, 3, "c1 is not asked for");
  // A release that is gone stops the publish only while it is on its way to the TVs.
  const gone = async () => { throw new Error("404"); };
  await assert.rejects(approvedCommits({ ...ask, attest: gone }), /404/);
  assert.deepEqual(await approvedCommits({ ...ask, attest: gone, now: now + 1000 }), []);
  assert.deepEqual(await approvedCommits({ ...ask, since: "c2" }), ["c3"]);
});

test("an own release without every proof does not", async () => {
  for (const [why, change] of [
    ["another file changed too", { files: ["apps/tizenshelf.json", "apps/jellyfin.json"] }],
    ["another entry", { files: ["apps/jellyfin.json"] }],
    ["not a TizenShelf release", { url: `https://github.com/someone/tizenshelf/releases/download/${TAG}/${ASSET}` }],
    ["no hash", { sha256: null }],
    ["no provenance", { attestation: null }],
    ["signed by another workflow", { attestation: provenance({ buildSignerURI: "https://github.com/tizenshelf/tizenshelf/.github/workflows/ci.yml@refs/tags/v0.10.1" }) }],
    ["not deployed by the owner", { approvals: deployed(8) }],
    ["not deployed", { approvals: [] }],
  ]) {
    assert.equal(await ownReleaseDeployed(release(change)), false, why);
  }
});
