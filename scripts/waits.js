// Keeps one issue, "Updates that wait", that lists every open pull request of the update bot that
// waits for a person, with the reason in one line, taken from its review card (report.yml). So the
// owner reads one list instead of each card or a run's log. alarm.yml runs it every hour. The list
// holds only the card's fixed reason texts and the pull request's own number and title, bounded.
"use strict";

const { ownerApproved, blockers, WAITS_FOR_OWNER } = require("./merge-gate.js");

const TITLE = "Updates that wait";
// The owner's account (CODEOWNERS) by its number, as in merge.yml.
const OWNER_ID = 362398322;
const CARD = "<!-- tizenshelf-scan -->";
const MERGE = require("./merge-pr.js").MARKER;
const SWITCH = /^Automatic merging is switched off/;
const SCAN = /^The scan says a person has to decide/;
const NOT_MERGED = "**Not merged automatically:**";

const items = (text) =>
  text
    .split("\n")
    .filter((line) => line.startsWith("- "))
    .map((line) => line.slice(2).trim());

/**
 * What a person has to decide, from a review card: the gate's reasons, and the scan's own in place
 * of the gate's word that the scan wants one. Not the switch, and not what the scan only noted.
 */
function causesOf(card) {
  const gate = items(card.split(NOT_MERGED)[1] || "").filter((reason) => !SWITCH.test(reason));
  const decision = (card.split("## Decision")[1] || "").split(/\n## |\nSeen, and not a reason to wait:/)[0];
  const scan = items(decision);
  return gate.flatMap((reason) => (SCAN.test(reason) && scan.length ? scan : [reason]));
}

/** One bounded line; a code span that the cut left open is closed, so no text comes out of it. */
function short(line) {
  if (line.length <= 300) return line;
  const cut = line.slice(0, 299);
  return `${cut}${cut.split("`").length % 2 ? "" : "`"}…`;
}

/**
 * Why a review card's pull request waits, in one line. `stops` is what merge-gate.js's blockers()
 * says stops the merge, the same function the merge reads. While it waits for the owner: what he
 * has to decide (causesOf). Reason texts are the tools' fixed sentences; anything from a package in them
 * is a code span.
 */
function reasonOf(card, stops = [WAITS_FOR_OWNER]) {
  if (!card) return "No review card yet: the scan has not reported.";
  if (stops[0] !== WAITS_FOR_OWNER) {
    return stops[0] ?? "Nothing stops it, but it did not merge: read the merge job of its last report run.";
  }
  const causes = causesOf(card);
  if (!causes.length) return "Every check passed: it waits only for the switch (AUTO_MERGE_ENABLED) or your approval.";
  return short(causes.join(" "));
}

/**
 * What the merge wrote when it did not merge this head (merge-pr.js's comment), as reasons. A
 * refusal the gate cannot see (a ruleset, a conflict) is only there.
 */
function mergeNote(comments, head) {
  const note = comments.find(
    (comment) => comment.body && comment.body.startsWith(MERGE) && comment.user && comment.user.type === "Bot"
  );
  return note && note.body.includes(`(head ${head})`) ? items(note.body) : [];
}

/** The issue's text for the waiting pull requests: [{ number, title, createdAt, card, stops }]. */
function body(waiting, now) {
  if (!waiting.length) return "Nothing waits for you.\n";
  const hours = (time) => Math.round((now - Date.parse(time)) / 3600000);
  const lines = waiting
    .sort((a, b) => a.number - b.number)
    .map((pr) => {
      const title = String(pr.title).replace(/[`\r\n]+/g, " ").slice(0, 80);
      return `- #${pr.number} \`${title}\`, ${hours(pr.createdAt)} h: ${reasonOf(pr.card, pr.stops)}`;
    });
  return `${lines.join("\n")}\n\nThis list changes by itself every hour. Approve a pull request to merge it.\n`;
}

async function sweepWaits({ github, context, botId = Number(process.env.UPDATE_BOT_ID), ownerId = OWNER_ID, now = Date.now() }) {
  if (!Number.isInteger(botId) || botId <= 0) throw new Error("The update bot's numeric id is not set");
  const { owner, repo } = context.repo;
  const open = await github.paginate(github.rest.pulls.list, { owner, repo, state: "open", per_page: 100 });
  const waiting = [];
  for (const pr of open.filter((candidate) => candidate.user && candidate.user.id === botId)) {
    const head = pr.head.sha;
    const comments = await github.paginate(github.rest.issues.listComments, { owner, repo, issue_number: pr.number, per_page: 100 });
    const card = comments.find((comment) => comment.body && comment.body.startsWith(CARD) && comment.user && comment.user.type === "Bot");
    const reviews = await github.paginate(github.rest.pulls.listReviews, { owner, repo, pull_number: pr.number, per_page: 100 });
    const statuses = await github.paginate(github.rest.repos.listCommitStatusesForRef, { owner, repo, ref: head, per_page: 100 });
    const cardStatus = statuses.find((status) => status.context === "review-card")?.state;
    // The gate's yes for this head: its card has no "not merged" part (report.yml).
    const cleared = Boolean(card) && cardStatus === "success" && !card.body.includes(NOT_MERGED);
    const stops = blockers({
      approved: ownerApproved(reviews, ownerId, head),
      cleared,
      behind: (await github.rest.repos.compareCommitsWithBasehead({ owner, repo, basehead: `${pr.base.ref}...${head}` })).data.behind_by > 0,
      checkRuns: await github.paginate(github.rest.checks.listForRef, { owner, repo, ref: head, per_page: 100 }),
      card: cardStatus,
    });
    if (!stops.length) stops.push(...mergeNote(comments, head));
    waiting.push({ number: pr.number, title: pr.title, createdAt: pr.created_at, card: card && card.body, stops });
  }
  const text = body(waiting, now);
  const issues = await github.paginate(github.rest.issues.listForRepo, { owner, repo, state: "open", creator: "github-actions[bot]", per_page: 100 });
  const mine = issues.find((issue) => issue.title === TITLE && !issue.pull_request);
  if (!mine) await github.rest.issues.create({ owner, repo, title: TITLE, body: text });
  else if (mine.body !== text) await github.rest.issues.update({ owner, repo, issue_number: mine.number, body: text });
  return waiting.length;
}

module.exports = { reasonOf, body, mergeNote, sweepWaits };
