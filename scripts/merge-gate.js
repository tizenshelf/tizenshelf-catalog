// The last word before a pull request merges on its own. report.yml runs it
// from the default branch with the facts it read through the API; nothing
// from the pull request is run. Every missing or doubtful fact is a reason
// not to merge, and the answer is then "a person decides".
"use strict";

const SHA = /^[0-9a-f]{40}$/;

/**
 * @param {object} facts
 * @param {boolean} facts.enabled      the repository variable AUTO_MERGE_ENABLED is exactly "true"
 * @param {object|null} facts.decision the scan's decision.json: { label, wouldMerge, scannedSha }
 * @param {string} facts.scannedHead   the pull request head the scan workflow ran on (workflow_run.head_sha)
 * @param {string} facts.currentHead   the head the API reports now
 * @param {object} facts.pr            what the API says about the pull request now: { userId, userType, headRepo, headRef, baseRef, commits: [{ authorId, committerId }] }
 * @param {object} facts.run           the scan run: { headRepositoryId, headBranch }
 * @param {object} facts.repo          this repository: { id, fullName, defaultBranch }
 * @param {number} facts.botId         the update bot's numeric user id (a repository variable, no default)
 * @param {boolean} facts.onlyEntries  the change touches nothing but app entries
 * @param {string[]} facts.entries     the entry ids the change touches
 * @param {string[]} facts.watched     entry ids with an open "upstream-changed" issue
 * @returns {{ merge: boolean, reasons: string[] }}
 */
function mayMerge(facts) {
  const reasons = [];
  const decision = facts.decision;
  if (!facts.enabled) reasons.push("Automatic merging is switched off (the repository variable AUTO_MERGE_ENABLED is not true).");
  if (!decision || decision.label !== "auto-merge" || decision.wouldMerge !== true) {
    reasons.push("The scan says a person has to decide (see the report above).");
  }
  const { pr, run, repo } = facts;
  if (!Number.isInteger(facts.botId) || facts.botId <= 0) {
    reasons.push("The update bot's numeric id is not set (the repository variable UPDATE_BOT_ID).");
  } else if (pr.userId !== facts.botId) {
    reasons.push("The pull request is not the update bot's.");
  }
  // From this repository's own bump branch, into the default branch, and nothing else.
  if (pr.headRepo !== repo.fullName || run.headRepositoryId !== repo.id) {
    reasons.push("The pull request does not come from a branch of this repository.");
  }
  if (!/^bump\/[a-z0-9][a-z0-9-]*-[A-Za-z0-9._-]+$/.test(pr.headRef || "") || run.headBranch !== pr.headRef) {
    reasons.push("The pull request's branch is not one of the update bot's bump branches.");
  }
  if (pr.baseRef !== repo.defaultBranch) reasons.push("The pull request does not target the default branch.");
  if (
    !Array.isArray(pr.commits) ||
    pr.commits.length === 0 ||
    pr.commits.some((commit) => commit.authorId !== facts.botId || commit.committerId !== facts.botId)
  ) {
    reasons.push("Not every commit of the pull request was authored and committed by the update bot.");
  }
  if (!facts.onlyEntries || facts.entries.length === 0) reasons.push("The change touches more than app entries.");
  if (!SHA.test(facts.scannedHead || "") || !SHA.test(facts.currentHead || "")) {
    reasons.push("The scanned or current head commit is unknown.");
  } else if (facts.scannedHead !== facts.currentHead) {
    reasons.push("The pull request changed after it was scanned (head " + facts.currentHead + ", scanned " + facts.scannedHead + ").");
  } else if (!decision || decision.scannedSha !== facts.scannedHead) {
    reasons.push("The scan's own record of the commit it scanned does not match the pull request head.");
  }
  const watched = facts.entries.filter((id) => facts.watched.includes(id));
  if (watched.length) {
    reasons.push("The upstream of " + watched.join(", ") + " changed and an issue about it is still open.");
  }
  return { merge: reasons.length === 0, reasons };
}

module.exports = { mayMerge };
