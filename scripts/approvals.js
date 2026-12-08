// The commits of main that the owner approved, for the rollout stamp (publish.yml): an approved
// version goes to every TV at once, any other waits. Only what GitHub records about the pull request
// that brought a commit counts: who merged it, and the owner's own review. Nothing a pull request can
// write is read: not its author, its commits' names and messages, its text or its files.
"use strict";

const { ownerApproved } = require("./merge-gate.js");

const QUERY = `query ($owner: String!, $repo: String!, $sha: String!, $after: String) {
  repository(owner: $owner, name: $repo) {
    databaseId
    object(expression: $sha) {
      ... on Commit {
        history(first: 100, after: $after, path: "apps") {
          pageInfo { hasNextPage endCursor }
          nodes {
            oid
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
  const merged = pulls.filter(
    (pr) => pr.merged && pr.baseRefName === branch && pr.baseRepository?.databaseId === repositoryId,
  );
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

/** The approved commits among those that touched the app entries, newest first. */
async function approvedCommits({ github, owner, repo, sha, branch, ownerId }) {
  if (!Number.isInteger(ownerId) || ownerId <= 0) throw new Error("The owner's numeric id is not set");
  const commits = [];
  for (let after = null; ; ) {
    const { repository } = await github.graphql(QUERY, { owner, repo, sha, after });
    const { nodes, pageInfo } = repository.object.history;
    for (const node of nodes) {
      const facts = { ownerId, repositoryId: repository.databaseId, branch };
      if (approvedByOwner(node.associatedPullRequests.nodes, facts)) commits.push(node.oid);
    }
    if (!pageInfo.hasNextPage) return commits;
    after = pageInfo.endCursor;
  }
}

module.exports = { approvedByOwner, approvedCommits, QUERY };
