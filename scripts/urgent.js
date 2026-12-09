// The owner marks an update of the update bot urgent (docs/review.md): the label "urgent" and one
// comment "Urgent: <reason>" on its pull request. Both count only when the owner's account made them,
// by its numeric id from the API; the comment's text is data, a reason of one plain line.
// urgent.yml writes the entry's urgent field from them (markUrgent); scan-pr.sh checks that an urgent
// field on the bot's pull request is exactly what they say (`node scripts/urgent.js check <entry>`).
"use strict";

const MAX_REASON = 120;
// As the store's catalog check: no control characters, nothing that looks like markup.
const PLAIN = /^[^\x00-\x1f\x7f<>]+$/;

/**
 * What the owner said, read from the pull request's labels, its issue events and its comments (oldest
 * first, as the API lists them).
 * @returns {{ reason: string, by: string } | { error: string }}
 */
function ownerMark({ labels, events, comments, ownerId }) {
  if (!Number.isInteger(ownerId) || ownerId <= 0) return { error: "The owner's numeric id is not set." };
  if (!labels.some((label) => label.name === "urgent")) return { error: "The pull request has no urgent label." };
  const labeled = events.filter((event) => event.event === "labeled" && event.label?.name === "urgent").pop();
  if (labeled?.actor?.id !== ownerId) return { error: "The owner did not set the urgent label." };
  const comment = comments.filter((c) => c.user?.id === ownerId && /^Urgent:/.test(c.body || "")).pop();
  if (!comment) return { error: 'The owner has not commented "Urgent: <reason>".' };
  const body = comment.body.trim();
  const reason = body.slice("Urgent:".length).trim();
  if (/[\r\n]/.test(body)) return { error: "The reason is more than one line." };
  if (!PLAIN.test(reason)) return { error: "The reason is empty or not plain text." };
  if (reason.length > MAX_REASON) return { error: `The reason is longer than ${MAX_REASON} characters.` };
  return { reason, by: comment.user.login };
}

/** The urgent field for the version the entry lists. */
function urgentField(entry, reason) {
  const version = entry.source?.type === "npm" ? entry.source.version : entry.source?.tag;
  return { version, reason };
}

/** Whether the entry's urgent field is exactly what the owner said: an error, or null. */
function checkEntry(entry, mark) {
  if (mark.error) return mark.error;
  const wanted = urgentField(entry, mark.reason);
  const urgent = entry.urgent;
  if (!urgent || Object.keys(urgent).length !== 2 || urgent.version !== wanted.version || urgent.reason !== wanted.reason) {
    return `The urgent field is not ${JSON.stringify(wanted)}, which the owner's label and comment say.`;
  }
  return null;
}

/**
 * Writes the urgent field on the update bot's branch, with the update App's client (`writer`), when the
 * owner's label and comment are both there. Reads go through `github`, the workflow's read-only token.
 */
async function markUrgent({
  github,
  writer,
  context,
  core,
  pullNumber,
  ownerId = Number(process.env.OWNER_ID),
  botId = Number(process.env.UPDATE_BOT_ID),
}) {
  const { owner, repo } = context.repo;
  const repository = context.payload.repository;
  const pr = (await github.rest.pulls.get({ owner, repo, pull_number: pullNumber })).data;
  if (!Number.isInteger(botId) || botId <= 0) throw new Error("The update bot's numeric id is not set");
  if (
    pr.state !== "open" ||
    pr.user?.id !== botId ||
    pr.head.repo?.full_name !== repository.full_name ||
    !/^bump\//.test(pr.head.ref) ||
    pr.base.ref !== repository.default_branch
  ) {
    core.notice(`#${pullNumber} is not an open update of the update bot.`);
    return;
  }
  const [events, comments] = await Promise.all([
    github.paginate(github.rest.issues.listEvents, { owner, repo, issue_number: pullNumber, per_page: 100 }),
    github.paginate(github.rest.issues.listComments, { owner, repo, issue_number: pullNumber, per_page: 100 }),
  ]);
  const mark = ownerMark({ labels: pr.labels, events, comments, ownerId });
  if (mark.error) {
    core.notice(`#${pullNumber} is not marked urgent: ${mark.error}`);
    return;
  }
  const files = await github.paginate(github.rest.pulls.listFiles, { owner, repo, pull_number: pullNumber, per_page: 100 });
  const entries = files.filter((file) => /^apps\/[a-z0-9-]+\.json$/.test(file.filename));
  if (files.length !== 1 || entries.length !== 1 || !["added", "modified"].includes(entries[0].status)) {
    throw new Error(`#${pullNumber} does not change exactly one app entry`);
  }
  const path = entries[0].filename;
  const file = (await github.rest.repos.getContent({ owner, repo, path, ref: pr.head.sha })).data;
  const entry = JSON.parse(Buffer.from(file.content, "base64").toString("utf8"));
  if (checkEntry(entry, mark) === null) {
    core.info(`${path} is already urgent with this reason.`);
    return;
  }
  const next = { ...entry, urgent: urgentField(entry, mark.reason) };
  if (!next.urgent.version) throw new Error(`${path} lists no version`);
  // Pinned to the file the head has: if the branch moved, GitHub refuses.
  await writer.rest.repos.createOrUpdateFileContents({
    owner,
    repo,
    path,
    branch: pr.head.ref,
    sha: file.sha,
    message: `bump(${entry.id}): mark ${next.urgent.version} urgent\n\nThe owner marked this version urgent on the pull request.`,
    content: Buffer.from(JSON.stringify(next, null, 2) + "\n").toString("base64"),
  });
  core.info(`Marked ${path} urgent.`);
}

// The scan's check: GH_TOKEN (read-only), REPO, PR_NUMBER, OWNER_ID. Prints the owner's login.
async function check(entryPath) {
  const { GH_TOKEN, REPO, PR_NUMBER } = process.env;
  const ownerId = Number(process.env.OWNER_ID);
  if (!/^[\w.-]+\/[\w.-]+$/.test(REPO || "") || !/^[1-9]\d*$/.test(PR_NUMBER || "")) {
    throw new Error("REPO or PR_NUMBER is not set");
  }
  const get = async (path) => {
    const items = [];
    for (let page = 1; page <= 10; page += 1) {
      const response = await fetch(`https://api.github.com/repos/${REPO}/${path}?per_page=100&page=${page}`, {
        headers: { Accept: "application/vnd.github+json", ...(GH_TOKEN ? { Authorization: `Bearer ${GH_TOKEN}` } : {}) },
      });
      if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${path}`);
      const data = await response.json();
      if (!Array.isArray(data)) return data;
      items.push(...data);
      if (data.length < 100) break;
    }
    return items;
  };
  const issue = await get(`issues/${PR_NUMBER}`);
  const mark = ownerMark({
    labels: issue.labels || [],
    events: await get(`issues/${PR_NUMBER}/events`),
    comments: await get(`issues/${PR_NUMBER}/comments`),
    ownerId,
  });
  const entry = JSON.parse(require("node:fs").readFileSync(entryPath, "utf8"));
  const error = checkEntry(entry, mark);
  if (error) throw new Error(error);
  if (!/^[A-Za-z0-9-]+$/.test(mark.by)) throw new Error("The owner's login is not a login");
  return mark.by;
}

if (require.main === module) {
  const [command, entryPath] = process.argv.slice(2);
  if (command !== "check" || !entryPath) {
    console.error("usage: node scripts/urgent.js check <entry>");
    process.exit(2);
  }
  check(entryPath).then(
    (by) => console.log(by),
    (error) => {
      console.error(error.message);
      process.exit(1);
    }
  );
}

module.exports = { ownerMark, urgentField, checkEntry, markUrgent, MAX_REASON };
