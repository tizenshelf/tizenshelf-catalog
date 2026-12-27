// The last word before a pull request merges on its own. report.yml runs it
// from the default branch with the facts it read through the API; nothing
// from the pull request is run. Every missing or doubtful fact is a reason
// not to merge, and the answer is then "a person decides".
"use strict";

const SHA = /^[0-9a-f]{40}$/;
// GitHub's own account "web-flow": it commits for whoever writes through the API or the web, the bot too.
const WEB_FLOW_ID = 19864447;

const SCAN_UNFINISHED = "The scan did not finish (see the report above). Run its failed job again: nothing merges before that.";

/**
 * @param {object} facts
 * @param {boolean} facts.enabled      the repository variable AUTO_MERGE_ENABLED is exactly "true"
 * @param {object|null} facts.decision the scan's decision.json: { label, finished, wouldMerge, scannedSha }
 * @param {string} facts.scannedHead   the pull request head the scan workflow ran on (workflow_run.head_sha)
 * @param {string} facts.currentHead   the head the API reports now
 * @param {object} facts.pr            what the API says about the pull request now: { userId, userType, headRepo, headRef, baseRef, commits: [{ authorId, committerId, verified }] }
 * @param {object} facts.run           the scan run: { headRepositoryId, headBranch }
 * @param {object} facts.repo          this repository: { id, fullName, defaultBranch }
 * @param {number} facts.botId         the update bot's numeric user id (a repository variable, no default)
 * @param {boolean} facts.onlyEntries  the change touches nothing but app entries
 * @param {string[]} facts.entries     the entry ids the change touches
 * @param {string[]} facts.watched     entry ids with an open "upstream-changed" or "rescan-match" issue
 * @param {{ status: string }} facts.virustotal the VirusTotal lookup (scripts/virustotal.js): not-configured, clean, detected or error
 * @param {boolean} [facts.ownRelease] TizenShelf's own release that the owner deployed (scripts/own-release.js):
 *   it stands for his approval, so the switch and the scan's verdict do not stop it; nothing else changes
 * @returns {{ merge: boolean, ownRelease: boolean, reasons: string[] }}
 */
function mayMerge(facts) {
  const reasons = [];
  const decision = facts.decision;
  const ownRelease = facts.ownRelease === true && facts.entries.length === 1 && facts.entries[0] === "tizenshelf";
  if (!facts.enabled && !ownRelease) reasons.push("Automatic merging is switched off (the repository variable AUTO_MERGE_ENABLED is not true).");
  if (decision && decision.finished !== true) {
    reasons.push(SCAN_UNFINISHED);
  } else if (!ownRelease && (!decision || decision.label !== "auto-merge" || decision.wouldMerge !== true)) {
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
    pr.commits.some(
      (commit) => commit.authorId !== facts.botId || ![facts.botId, WEB_FLOW_ID].includes(commit.committerId)
    )
  ) {
    reasons.push("Not every commit of the pull request was authored and committed by the update bot.");
  } else if (pr.commits.some((commit) => commit.verified !== true)) {
    // The ids come from the commit's email, which anyone who can push may borrow; a signature cannot be.
    reasons.push("Not every commit of the pull request has a signature GitHub verified.");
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
    reasons.push("An issue about " + watched.join(", ") + " is still open (its upstream changed, or a re-scan matched).");
  }
  const vt = facts.virustotal && facts.virustotal.status;
  if (vt === "detected") reasons.push("VirusTotal engines flag a package of this change (see the report above).");
  else if (vt === "unknown") reasons.push("VirusTotal has no analysis of a package of this change (not uploaded, or not finished in time).");
  else if (vt !== "clean" && vt !== "not-configured") reasons.push("The VirusTotal lookup failed or gave no result.");
  return { merge: reasons.length === 0, ownRelease, reasons };
}

/**
 * The review card's last part: what happens next with the pull request.
 * @param {{ merge: boolean, reasons: string[] }} gate mayMerge's answer
 * @param {string} head the scanned commit
 * @param {boolean} isBot the pull request is the update bot's
 */
function cardFooter(gate, head, isBot) {
  // No word on approval: an approval would not merge it.
  if (gate.reasons.includes(SCAN_UNFINISHED)) return `**${SCAN_UNFINISHED}**\n\n_Head ${head}._`;
  if (gate.merge) {
    return `_Head ${head}. Every check passed and the update bot opened this: it merges in the next minutes. If main moves first, the update bot makes it again on main after that push, and the scan runs again._`;
  }
  const approve = `_Head ${head}. **Approve this pull request to merge it**: it merges once every check passed._`;
  // Reasons are fixed texts of the gate, except the commit ids and entry ids it names.
  return isBot ? `**Not merged automatically:**\n\n${gate.reasons.map((reason) => `- ${reason}`).join("\n")}\n\n${approve}` : approve;
}

/**
 * The repository owner's last word on the pull request approves exactly this head commit. A comment
 * changes nothing; a later "changes requested" or a dismissed review takes the approval back, and an
 * approval of an earlier head says nothing about this one.
 * @param {{ user: { id: number } | null, state: string, commit_id: string }[]} reviews oldest first, as the API lists them
 * @param {number} ownerId
 * @param {string} head
 */
function ownerApproved(reviews, ownerId, head) {
  let last = null;
  for (const review of reviews) {
    if (review.user && review.user.id === ownerId && ["APPROVED", "CHANGES_REQUESTED", "DISMISSED"].includes(review.state)) {
      last = review;
    }
  }
  return Boolean(last && last.state === "APPROVED" && SHA.test(head || "") && last.commit_id === head);
}

// The dynamic run may fail on its own (continue-on-error); the review card then says it did not happen.
const MAY_FAIL = ["dynamic"];
// The checks that the main ruleset requires. The App that merges is not held by the ruleset.
const REQUIRED_CHECKS = ["required"];

/**
 * What still stops a merge of a head commit: a check run that has not finished or did not pass, or
 * no review card posted for that commit (report.yml's commit status "review-card"). Each reason
 * says what happens next.
 * @param {{ checkRuns: { name: string, status: string, conclusion: string | null }[], card: string | undefined }} facts
 * @returns {string[]} reasons, empty when nothing stops it
 */
function mergeBlockers({ checkRuns, card }) {
  const reasons = [];
  const name = (run) => "`" + String(run.name).replace(/[`\r\n]+/g, " ").slice(0, 80) + "`";
  if (!checkRuns.length) reasons.push("No check has run on this commit yet: the merge is tried again when the checks finish.");
  for (const run of checkRuns) {
    if (run.status !== "completed") reasons.push("The check " + name(run) + " has not finished: the merge is tried again when it finishes.");
    else if (!["success", "neutral", "skipped"].includes(run.conclusion) && !MAY_FAIL.includes(run.name)) {
      reasons.push("The check " + name(run) + " did not pass: run it again, or push a fix, which is a new head and needs a new approval.");
    }
  }
  for (const required of REQUIRED_CHECKS) {
    if (checkRuns.length && !checkRuns.some((run) => run.name === required)) {
      reasons.push("The check `" + required + "` has not run on this commit yet: the merge is tried again when it finishes.");
    }
  }
  if (card !== "success") reasons.push("No review card was posted for this commit yet: the merge is tried again when the scan reports.");
  return reasons;
}

const WAITS_FOR_OWNER = "It waits for the owner's approval of its head commit.";
const MAIN_MOVED =
  "Main moved since the scan: the update bot makes it again on main after that push, and the scan runs again.";

/**
 * Everything that stops a pull request from merging now, the one that matters first; empty when
 * it merges. The merge (merge-pr.js) and the list of waiting updates (waits.js) both read it, so
 * the list never says that something merges when the merge would not do it.
 * @param {object} facts
 * @param {boolean} facts.approved the owner approved the head commit
 * @param {boolean} facts.cleared  the gate let the update bot's change through at this head
 * @param {boolean} facts.behind   main moved since the scan
 * @param {object[]} facts.checkRuns the head's check runs
 * @param {string|undefined} facts.card the head's review-card status
 */
function blockers({ approved, cleared, behind, checkRuns, card }) {
  // report.yml's status for a scan that did not finish: no approval changes that.
  if (card === "failure") return [SCAN_UNFINISHED];
  if (!approved && !cleared) return [WAITS_FOR_OWNER];
  // What lands must be what was scanned on this main; the owner's approval is for the change itself.
  if (!approved && behind) return [MAIN_MOVED];
  return mergeBlockers({ checkRuns, card });
}

// Dependabot's account. It updates only the actions that the workflows use (.github/dependabot.yml).
const DEPENDABOT_ID = 49699333;

/**
 * What stops a Dependabot pull request from merging without a review; empty when nothing does.
 * Its change is clean when it is Dependabot's own, nothing else was pushed to it, it touches only
 * workflow and action files, and every check of its head passed.
 * @param {object} facts
 * @param {object} facts.pr        { userId, headRepo, headRef, baseRef }
 * @param {object} facts.repo      { fullName, defaultBranch }
 * @param {{ authorId: number, committerId: number, verified: boolean }[]} facts.commits
 * @param {string[]} facts.files   the paths the pull request changes
 * @param {{ name: string, status: string, conclusion: string | null }[]} facts.checkRuns the head's check runs
 * @returns {string[]}
 */
function dependabotBlockers({ pr, repo, commits, files, checkRuns }) {
  const reasons = [];
  if (pr.userId !== DEPENDABOT_ID) reasons.push("The pull request is not Dependabot's.");
  if (pr.headRepo !== repo.fullName || !/^dependabot\/github_actions\//.test(pr.headRef || "")) {
    reasons.push("The pull request's branch is not one of Dependabot's action update branches in this repository.");
  }
  if (pr.baseRef !== repo.defaultBranch) reasons.push("The pull request does not target the default branch.");
  if (
    commits.length === 0 ||
    commits.some((commit) => commit.authorId !== DEPENDABOT_ID || ![DEPENDABOT_ID, WEB_FLOW_ID].includes(commit.committerId))
  ) {
    reasons.push("Not every commit of the pull request was authored and committed by Dependabot.");
  } else if (commits.some((commit) => commit.verified !== true)) {
    reasons.push("Not every commit of the pull request has a signature GitHub verified.");
  }
  if (files.length === 0 || files.some((file) => !/^\.github\/(?:workflows|actions)\//.test(file))) {
    reasons.push("The change touches more than workflow and action files.");
  }
  if (checksPending(checkRuns)) reasons.push("Not every check of this commit has finished: the merge is tried again within the hour.");
  for (const run of checkRuns) {
    if (run.status === "completed" && !["success", "neutral", "skipped"].includes(run.conclusion)) {
      reasons.push("The check `" + String(run.name).replace(/[`\r\n]+/g, " ").slice(0, 80) + "` did not pass.");
    }
  }
  return reasons;
}

// A check of the head has not finished, or a required one has not started yet.
function checksPending(checkRuns) {
  return (
    checkRuns.some((run) => run.status !== "completed") ||
    REQUIRED_CHECKS.some((required) => !checkRuns.some((run) => run.name === required))
  );
}

module.exports = {
  mayMerge, ownerApproved, mergeBlockers, blockers, dependabotBlockers, checksPending, DEPENDABOT_ID, WAITS_FOR_OWNER, MAIN_MOVED,
  SCAN_UNFINISHED, cardFooter,
};
