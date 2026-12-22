// The commits of main that the owner approved, for the rollout stamp (publish.yml): an approved
// version goes to every TV at once, any other waits. What GitHub records about the pull request
// that brought a commit counts: who merged it, and the owner's own review. Nothing else a pull
// request writes is read: not its author, its commits' names and messages, its text or its files.
// One exception: a commit that changes only TizenShelf's own entry, to a release whose build
// provenance names release.yml at its tag in a run the owner deployed (scripts/own-release.js).
// That deploy is his approval. The entry gives only the address and hash; both are checked
// against GitHub and Sigstore here again, so the merge gate's word is not taken for it.
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { ownerApproved } = require("./merge-gate.js");
const { releaseOf, provenanceRun, ownerDeployed, REPO, WORKFLOW } = require("./own-release.js");

// As EVERYONE_HOURS in tizenshelf's packages/core: by then a version is on every TV, approved or not.
const EVERYONE_MS = 72 * 3600 * 1000;
const OWN_ENTRY = "apps/tizenshelf.json";

const QUERY = `query ($owner: String!, $repo: String!, $sha: String!, $after: String) {
  repository(owner: $owner, name: $repo) {
    databaseId
    object(expression: $sha) {
      ... on Commit {
        history(first: 100, after: $after, path: "apps") {
          pageInfo { hasNextPage endCursor }
          nodes {
            oid
            committedDate
            associatedPullRequests(first: 10) {
              nodes {
                merged
                baseRefName
                headRefOid
                baseRepository { databaseId }
                mergedBy { ... on User { databaseId } }
                reviews(last: 100, states: [APPROVED, CHANGES_REQUESTED, DISMISSED]) {
                  nodes { state author { ... on User { databaseId } } commit { oid } }
                }
              }
            }
          }
        }
      }
    }
  }
}`;

/**
 * Whether the owner approved what these pull requests brought: every one that merged into the
 * default branch here was merged by the owner, or approved by the owner at the head that merged.
 * @param {object[]} pulls       a commit's associatedPullRequests
 * @param {object} facts
 * @param {number} facts.ownerId the owner's numeric user id (an App's has none here: only a User's is asked for)
 */
function approvedByOwner(pulls, { ownerId, repositoryId, branch }) {
  const merged = mergedHere(pulls, { repositoryId, branch });
  return (
    merged.length > 0 &&
    merged.every(
      (pr) =>
        pr.mergedBy?.databaseId === ownerId ||
        ownerApproved(
          pr.reviews.nodes.map((review) => ({
            user: review.author?.databaseId ? { id: review.author.databaseId } : null,
            state: review.state,
            commit_id: review.commit?.oid,
          })),
          ownerId,
          pr.headRefOid,
        ),
    )
  );
}

/** The pull requests that merged into `branch` of this repository. */
function mergedHere(pulls, { repositoryId, branch }) {
  return pulls.filter(
    (pr) => pr.merged && pr.baseRefName === branch && pr.baseRepository?.databaseId === repositoryId,
  );
}

/**
 * Whether commit `oid` changes only TizenShelf's own entry, to a release the owner deployed.
 * @param {Function} attest ({ url, tag, asset, sha256 }) => the JSON of `gh attestation verify`, or null
 */
async function ownReleaseDeployed({ github, attest, owner, repo, oid, ownerId }) {
  const { data: commit } = await github.rest.repos.getCommit({ owner, repo, ref: oid });
  const [change, ...more] = commit.files ?? [];
  if (more.length || change?.filename !== OWN_ENTRY || change.status === "removed") return false;
  const { data: file } = await github.rest.repos.getContent({ owner, repo, path: OWN_ENTRY, ref: oid });
  let artifact;
  try {
    artifact = JSON.parse(Buffer.from(file.content, "base64").toString("utf8")).artifact;
  } catch {
    return false;
  }
  const release = releaseOf(artifact?.url);
  const sha256 = String(artifact?.sha256);
  if (!release || !/^[0-9a-f]{64}$/.test(sha256)) return false;
  const attestations = await attest({ url: artifact.url, ...release, sha256 });
  const { run, reasons } = provenanceRun(attestations, { ...release, sha256 });
  if (!run || reasons.length) return false;
  const [runOwner, runRepo] = REPO.split("/");
  const approvals = await github.request("GET /repos/{owner}/{repo}/actions/runs/{run_id}/approvals", {
    owner: runOwner,
    repo: runRepo,
    run_id: run,
  });
  return ownerDeployed(approvals.data, ownerId);
}

/**
 * `attest` for ownReleaseDeployed, with github-script's `exec`: the file at the address, checked
 * against the entry's hash, then its provenance through `gh attestation verify` (GH_TOKEN set).
 */
function attestWith(exec) {
  return async ({ url, tag, asset, sha256 }) => {
    // No answer is an error, not a "no": the publish waits rather than hold the release back.
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    const data = Buffer.from(await response.arrayBuffer());
    if (crypto.createHash("sha256").update(data).digest("hex") !== sha256) return null;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "release-"));
    const file = path.join(dir, asset);
    fs.writeFileSync(file, data);
    const { exitCode, stdout } = await exec.getExecOutput(
      "gh",
      ["attestation", "verify", file, "--repo", REPO, "--signer-workflow", `${REPO}/${WORKFLOW}`,
        "--source-ref", `refs/tags/${tag}`, "--format", "json"],
      { ignoreReturnCode: true, silent: true },
    );
    fs.rmSync(dir, { recursive: true });
    return exitCode === 0 ? JSON.parse(stdout) : null;
  };
}

/**
 * The approved commits among those that touched the app entries, newest first. Own releases are
 * checked after `since`: each one that is still on its way to the TVs, and the newest one that every
 * TV has. The latter's yes only says who approved it, so when it does not answer nothing stops.
 */
async function approvedCommits({ github, owner, repo, sha, branch, ownerId, since, attest, now = Date.now() }) {
  if (!Number.isInteger(ownerId) || ownerId <= 0) throw new Error("The owner's numeric id is not set");
  const commits = [];
  let old = false;
  const deployed = async (oid, everywhere) => {
    try {
      const yes = await ownReleaseDeployed({ github, attest, owner, repo, oid, ownerId });
      old ||= yes && everywhere;
      return yes;
    } catch (error) {
      if (!everywhere) throw error;
      console.log(`${oid}: not asked who approved it: ${error.message}`);
      return false;
    }
  };
  for (let after = null; ; ) {
    const { repository } = await github.graphql(QUERY, { owner, repo, sha, after });
    const { nodes, pageInfo } = repository.object.history;
    for (const node of nodes) {
      old ||= node.oid === since;
      const pulls = node.associatedPullRequests.nodes;
      const facts = { ownerId, repositoryId: repository.databaseId, branch };
      if (
        approvedByOwner(pulls, facts) ||
        (!old &&
          mergedHere(pulls, facts).length > 0 &&
          (await deployed(node.oid, now - Date.parse(node.committedDate) >= EVERYONE_MS)))
      ) {
        commits.push(node.oid);
      }
    }
    if (!pageInfo.hasNextPage) return commits;
    after = pageInfo.endCursor;
  }
}

module.exports = { approvedByOwner, approvedCommits, ownReleaseDeployed, attestWith, QUERY };
