// The issues of the daily watch (watch.yml): one for each entry whose upstream changed, or whose
// release GitHub or npm could not give on two days in a row. One day alone can be an outage.
"use strict";

const LABEL = "upstream-changed";
const code = (text) => "`" + String(text).replace(/[`\r\n]+/g, " ").slice(0, 200) + "`";

/**
 * @param {object} args
 * @param {{ changed: { id: string, changes: string[] }[], unreachable: string[] }} args.report today's
 * @param {object|null} args.yesterday yesterday's report, or null when there is none
 */
async function openIssues({ github, context, core, report, yesterday }) {
  const { owner, repo } = context.repo;
  const gone = report.unreachable.filter((id) => yesterday?.unreachable.includes(id));
  const changed = [
    ...report.changed,
    ...gone.map((id) => ({ id, changes: ["GitHub or npm has not given the listed release for two days: if it is gone, no TV can install it"] })),
  ];
  const open = await github.paginate(github.rest.issues.listForRepo, {
    owner, repo, state: "open", labels: LABEL, per_page: 100,
  });
  for (const item of changed) {
    if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(item.id)) continue;
    const title = `${LABEL}: ${item.id}`;
    const body = [
      `The upstream of ${code(item.id)} no longer matches what its entry pins:`,
      "",
      ...item.changes.slice(0, 20).map((change) => `- ${code(change)}`),
      "",
      "Until this issue is closed, the next update pull request for this app needs a person.",
      "Close it once you looked and the entry (or the app) is fine.",
    ].join("\n");
    const existing = open.find((issue) => issue.title === title);
    if (!existing) await github.rest.issues.create({ owner, repo, title, body, labels: [LABEL] });
    else if (existing.body !== body) await github.rest.issues.update({ owner, repo, issue_number: existing.number, body });
  }
  core.info(`${report.changed.length} changed, ${report.unreachable.length} unreachable, ${gone.length} of them for two days`);
}

module.exports = { openIssues };
