// Merges one pull request with the TizenShelf GitHub App's token (its push starts publish.yml) when
// the repository owner approved the pull request's head commit, or when report.yml's gate let an
// update bot change through and main has not moved since the scan, or (tryDependabot) when a
// Dependabot update is clean. report.yml and merge.yml run it
// from the default branch; it reads the pull request only through the API and runs nothing from it.
"use strict";

const { ownerApproved, blockers, dependabotBlockers, checksPending, MAIN_MOVED } = require("./merge-gate.js");

const MARKER = "<!-- tizenshelf-merge -->";

/**
 * @param {object} args
 * @param {object} args.github     github-script's client, with the App's token
 * @param {object} args.context    github-script's context
 * @param {object} args.core       github-script's core
 * @param {number} args.pullNumber
 * @param {{ scannedHead: string, scannedBase: string } | null} [args.bot] the gate's yes for the update bot
 */
async function tryMerge({ github, context, core, pullNumber, bot = null, ownerId = Number(process.env.OWNER_ID) }) {
  // The owner's user id from the workflow (as in publish.yml): the repository's owner is the
  // organization, which never reviews.
  if (!Number.isInteger(ownerId) || ownerId <= 0) throw new Error("The owner's numeric id is not set");
  const { owner, repo } = context.repo;
  const repository = context.payload.repository;
  const pr = (await github.rest.pulls.get({ owner, repo, pull_number: pullNumber })).data;
  if (pr.state !== "open" || pr.base.ref !== repository.default_branch) return;
  const head = pr.head.sha;

  const reviews = await github.paginate(github.rest.pulls.listReviews, {
    owner, repo, pull_number: pullNumber, per_page: 100,
  });
  const approved = ownerApproved(reviews, ownerId, head);
  const cleared = Boolean(bot && bot.scannedHead === head);
  if (!approved && !cleared) {
    core.info(`#${pullNumber}: the owner has not approved ${head}.`);
    if (bot) await needsReview(github, owner, repo, pullNumber);
    return;
  }
  // What lands must be what was scanned: the scan compared against this exact main.
  const main = (await github.rest.git.getRef({ owner, repo, ref: `heads/${pr.base.ref}` })).data.object.sha;
  const behind = Boolean(bot) && main !== bot.scannedBase;

  const checkRuns = await github.paginate(github.rest.checks.listForRef, { owner, repo, ref: head, per_page: 100 });
  const statuses = await github.paginate(github.rest.repos.listCommitStatusesForRef, {
    owner, repo, ref: head, per_page: 100,
  });
  const card = statuses.find((status) => status.context === "review-card")?.state;
  const reasons = blockers({ approved, cleared, behind, checkRuns, card });
  if (reasons.length === 0) {
    try {
      // Pinned to the head that was approved: if the branch moved, GitHub refuses.
      await github.rest.pulls.merge({ owner, repo, pull_number: pullNumber, sha: head, merge_method: "rebase" });
      core.info(`Merged #${pullNumber} at ${head}.`);
      return;
    } catch (error) {
      reasons.push(refusal(error));
    }
  }
  core.warning(`#${pullNumber} not merged: ${reasons.join(" ")}`);
  // Main moved: the update bot makes it again (bump.yml runs on every push), no person needed.
  if (!approved && reasons[0] === MAIN_MOVED) return;
  if (!approved) await needsReview(github, owner, repo, pullNumber);
  // The card said it merges; this says why it did not.
  const state = approved ? "Approved, not merged yet" : "Every check passed, not merged";
  await explain(github, owner, repo, pullNumber, state, head, reasons);
}

const REBASE = "@dependabot rebase";

/**
 * Merges a Dependabot update without a review when it is clean (merge-gate.js dependabotBlockers).
 * merge.yml runs it every hour: a run that Dependabot starts gets no secrets, so no run after its
 * checks can merge. While a check runs it waits. A clean update behind main asks Dependabot to
 * rebase it, once per head commit, so what merges is what was checked on this main. Anything else
 * gets the label needs-review and a comment that says why.
 */
async function tryDependabot({ github, context, core, pullNumber }) {
  const { owner, repo } = context.repo;
  const pr = (await github.rest.pulls.get({ owner, repo, pull_number: pullNumber })).data;
  if (pr.state !== "open") return;
  const head = pr.head.sha;
  const checkRuns = await github.paginate(github.rest.checks.listForRef, { owner, repo, ref: head, per_page: 100 });
  if (checksPending(checkRuns)) {
    core.info(`#${pullNumber}: the checks of ${head} have not finished.`);
    return;
  }
  const commits = await github.paginate(github.rest.pulls.listCommits, { owner, repo, pull_number: pullNumber, per_page: 100 });
  const files = await github.paginate(github.rest.pulls.listFiles, { owner, repo, pull_number: pullNumber, per_page: 100 });
  const reasons = dependabotBlockers({
    pr: { userId: pr.user?.id, headRepo: pr.head.repo?.full_name, headRef: pr.head.ref, baseRef: pr.base.ref },
    repo: { fullName: `${owner}/${repo}`, defaultBranch: pr.base.repo.default_branch },
    commits: commits.map((commit) => ({
      authorId: commit.author?.id,
      committerId: commit.committer?.id,
      verified: commit.commit.verification?.verified === true,
    })),
    // A renamed file counts at its old path too.
    files: files.flatMap((file) => [file.filename, file.previous_filename].filter(Boolean)),
    checkRuns,
  });
  if (reasons.length === 0) {
    const compare = await github.rest.repos.compareCommitsWithBasehead({
      owner, repo, basehead: `${pr.base.ref}...${head}`, per_page: 1,
    });
    if (compare.data.behind_by > 0) {
      const since = commits.at(-1).commit.committer.date;
      const comments = await github.paginate(github.rest.issues.listComments, {
        owner, repo, issue_number: pullNumber, since, per_page: 100,
      });
      if (!comments.some((comment) => comment.body === REBASE && comment.created_at > since)) {
        await github.rest.issues.createComment({ owner, repo, issue_number: pullNumber, body: REBASE });
      }
      core.info(`#${pullNumber}: ${head} is behind main; Dependabot rebases it.`);
      return;
    }
    try {
      await github.rest.pulls.merge({ owner, repo, pull_number: pullNumber, sha: head, merge_method: "rebase" });
      core.info(`Merged #${pullNumber} at ${head}.`);
      return;
    } catch (error) {
      reasons.push(refusal(error));
    }
  }
  core.warning(`#${pullNumber} not merged: ${reasons.join(" ")}`);
  await needsReview(github, owner, repo, pullNumber);
  await explain(github, owner, repo, pullNumber, "Not merged without a review", head, reasons);
}

// One comment per pull request says why it did not merge, where the list of waits (waits.js) reads it.
async function explain(github, owner, repo, pullNumber, state, head, reasons) {
  const body = [MARKER, `**${state}** (head ${head}):`, "", ...reasons.map((reason) => `- ${reason}`)].join("\n");
  const comments = await github.paginate(github.rest.issues.listComments, {
    owner, repo, issue_number: pullNumber, per_page: 100,
  });
  const mine = comments.find((comment) => comment.body && comment.body.startsWith(MARKER));
  if (!mine) await github.rest.issues.createComment({ owner, repo, issue_number: pullNumber, body });
  else if (mine.body !== body) await github.rest.issues.updateComment({ owner, repo, comment_id: mine.id, body });
}

// GitHub's own words for a refused merge, as one bounded line: the status alone says nothing.
function refusal(error) {
  const message = String(error.response?.data?.message ?? error.message ?? "")
    .replace(/[`\r\n]+/g, " ")
    .slice(0, 300);
  return `GitHub refused the merge (${error.status}): \`${message}\`. Approve again once this is solved, or merge by hand.`;
}

// The update bot's change did not go through after all: the label says a person decides.
async function needsReview(github, owner, repo, pullNumber) {
  await github.rest.issues.removeLabel({ owner, repo, issue_number: pullNumber, name: "auto-merge" }).catch(() => {});
  await github.rest.issues.addLabels({ owner, repo, issue_number: pullNumber, labels: ["needs-review"] });
}

module.exports = { tryMerge, tryDependabot, MARKER };
