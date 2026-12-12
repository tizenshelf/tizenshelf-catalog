// Keeps one issue, "Updates that wait", that lists every open pull request of the update bot that
// waits for a person, with the reason in one line, taken from its review card (report.yml). So the
// owner reads one list instead of each card or a run's log. alarm.yml runs it every hour. The list
// holds only the card's fixed reason texts and the pull request's own number and title, bounded.
"use strict";

const TITLE = "Updates that wait";
const CARD = "<!-- tizenshelf-scan -->";
const SWITCH = /^Automatic merging is switched off/;
const SCAN = /^The scan says a person has to decide/;

const items = (text) =>
  text
    .split("\n")
    .filter((line) => line.startsWith("- "))
    .map((line) => line.slice(2).trim());

/**
 * Why a review card's pull request waits, in one line: the scan's own reasons when the gate says
 * the scan wants a person, else the gate's first reason that is not the switch. Reason texts are
 * the tools' fixed sentences; anything from a package in them is a code span. `behind` says that
 * main moved past the pull request: a cleared update is then not merged (merge-pr.js) until the
 * update bot makes it again on main.
 */
function reasonOf(card, behind = false) {
  if (!card) return "No review card yet: the scan has not reported.";
  const gate = card.split("**Not merged automatically:**")[1];
  if (!gate && behind) return "Every check passed, but main moved since the scan: the update bot makes it again on main within the hour.";
  if (!gate) return "Every check passed, but it did not merge: read the merge job of its last report run.";
  const reasons = items(gate).filter((reason) => !SWITCH.test(reason));
  const scan = items((card.split("## Decision")[1] || "").split("\n## ")[0]);
  const line = reasons.some((reason) => SCAN.test(reason)) && scan.length ? scan.join(" ") : reasons[0];
  if (!line) return "Every check passed: it waits only for the switch (AUTO_MERGE_ENABLED) or your approval.";
  return line.length > 300 ? `${line.slice(0, 299)}…` : line;
}

/** The issue's text for the waiting pull requests: [{ number, title, createdAt, card, behind }]. */
function body(waiting, now) {
  if (!waiting.length) return "Nothing waits for you.\n";
  const hours = (time) => Math.round((now - Date.parse(time)) / 3600000);
  const lines = waiting
    .sort((a, b) => a.number - b.number)
    .map((pr) => {
      const title = String(pr.title).replace(/[`\r\n]+/g, " ").slice(0, 80);
      return `- #${pr.number} \`${title}\`, ${hours(pr.createdAt)} h: ${reasonOf(pr.card, pr.behind)}`;
    });
  return `${lines.join("\n")}\n\nThis list changes by itself every hour. Approve a pull request to merge it.\n`;
}

async function sweepWaits({ github, context, botId = Number(process.env.UPDATE_BOT_ID), now = Date.now() }) {
  if (!Number.isInteger(botId) || botId <= 0) throw new Error("The update bot's numeric id is not set");
  const { owner, repo } = context.repo;
  const open = await github.paginate(github.rest.pulls.list, { owner, repo, state: "open", per_page: 100 });
  const waiting = [];
  for (const pr of open.filter((candidate) => candidate.user && candidate.user.id === botId)) {
    const comments = await github.paginate(github.rest.issues.listComments, { owner, repo, issue_number: pr.number, per_page: 100 });
    const card = comments.find((comment) => comment.body && comment.body.startsWith(CARD) && comment.user && comment.user.type === "Bot");
    const behind = (await github.rest.repos.compareCommitsWithBasehead({ owner, repo, basehead: `${pr.base.ref}...${pr.head.sha}` })).data.behind_by > 0;
    waiting.push({ number: pr.number, title: pr.title, createdAt: pr.created_at, card: card && card.body, behind });
  }
  const text = body(waiting, now);
  const issues = await github.paginate(github.rest.issues.listForRepo, { owner, repo, state: "open", creator: "github-actions[bot]", per_page: 100 });
  const mine = issues.find((issue) => issue.title === TITLE && !issue.pull_request);
  if (!mine) await github.rest.issues.create({ owner, repo, title: TITLE, body: text });
  else if (mine.body !== text) await github.rest.issues.update({ owner, repo, issue_number: mine.number, body: text });
  return waiting.length;
}

module.exports = { reasonOf, body, sweepWaits };
