// Keeps waiting.json on the branch `waiting`: every open pull request that adds or changes one app,
// so the store's section for developers needs one request and not five for each app.
// docs/waiting-list.md has the format and the rules. waiting-list.yml runs it.
// Everything in a pull request is text from strangers: it is read through the API as data, bounded,
// and never run. Nobody approved these apps: the file is not signed and the catalog never names it.
"use strict";

const BRANCH = "waiting";
const README = "The apps that wait for a review; docs/waiting-list.md on main tells more. A workflow replaces this branch.\n";
const MAX_ROWS = 500;
const MAX_ENTRY_BYTES = 32 * 1024;
const PAGE = 50;
const ENTRY = /^apps\/([a-z0-9][a-z0-9-]{1,38}[a-z0-9])\.json$/;
// Reasons that every new app has: they say nothing about this one.
const USUAL = /^- (This is a new app, so|Only the update bot's pull requests)/;
// The rules of the scan (packages/catalog-tools/src/scan.ts in tizenshelf/tizenshelf).
const KINDS = new Set([
  "eval", "new-function", "dynamic-code", "remote-script", "child-process", "dynamic-require", "websocket", "server",
  "shared-folder", "sdbd", "loopback", "partner-privilege", "obfuscation", "native-binary", "binary-data",
  "unreadable-config", "background-start"
]);
const CARD = "<!-- tizenshelf-scan -->";

// Why an app cannot be tried. The store has its own words for each code; these are for people.
const BLOCKED = {
  several: "It changes more than the entry of one app.",
  name: "The file's name is not a valid app id.",
  renamed: "It renames an entry, so a person must read it first.",
  "not-scanned": "The scan has not reported on its newest commit yet.",
  "scan-failed": "The scan could not read the entry, its package or its pictures.",
  entry: "The entry is not readable: too large, not JSON, or its id is not the file's name."
};

const PULLS = `query($owner: String!, $repo: String!, $after: String) {
  repository(owner: $owner, name: $repo) {
    pullRequests(states: OPEN, first: ${PAGE}, after: $after, orderBy: {field: CREATED_AT, direction: ASC}) {
      totalCount
      pageInfo { hasNextPage endCursor }
      nodes {
        number title createdAt isDraft baseRefName headRefOid changedFiles
        author { login }
        files(first: 100) { nodes { path changeType } }
        commits(last: 1) { nodes { commit { oid status { context(name: "review-card") { state } } } } }
        comments(first: 20) { nodes { author { __typename login } body } }
      }
    }
  }
}`;

/** One line of plain text: no control or direction characters, at most `max` characters. */
const plain = (value, max) =>
  [...String(value).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ").trim()].slice(0, max).join("");

/** The review card that report.yml wrote for exactly this commit, or null. */
function cardOf(pull) {
  const commit = pull.commits.nodes[0]?.commit;
  if (commit?.oid !== pull.headRefOid || commit.status?.context?.state !== "SUCCESS") return null;
  const card = pull.comments.nodes.find(
    ({ author, body }) =>
      author?.__typename === "Bot" && author.login === "github-actions" && body.startsWith(CARD)
  );
  return card?.body.includes(`\n_Head ${pull.headRefOid}.`) ? card.body : null;
}

/**
 * How many findings of each kind the card lists. Every finding counts: one of an unknown rule, or
 * one that the card leaves out, is `other`. Older cards have a line for each finding.
 */
function kindsOf(card, findings) {
  const kinds = {};
  const add = (kind, count) => (kinds[kind] = (kinds[kind] ?? 0) + count);
  let left = findings;
  const list = (card.split("\n## Findings\n")[1] ?? "").split("\n## ")[0];
  for (const [, rule, count] of list.matchAll(/^- (?:\*\*new\*\* )?`([^`]*)`(?:: (\d+)| in )/gm)) {
    add(KINDS.has(rule) ? rule : "other", Number(count ?? 1));
    left -= Number(count ?? 1);
  }
  if (left > 0) add("other", left);
  return kinds;
}

/** The card in short, or null when the scan could not finish (then it has no line of checks). */
function readCard(card) {
  const line = /^privileges \+.*$/m.exec(card)?.[0].replaceAll("*", "");
  if (!line) return null;
  const check = (name) => plain(line.split(" · ").find((part) => part.startsWith(`${name} `))?.slice(name.length + 1) ?? "unknown", 40);
  const engines = /^- `[^`]*`: .*?(\d+) malicious, (\d+) suspicious,/m.exec(card.split("\n## VirusTotal").at(-1));
  const decision = (card.split("\n## Decision\n")[1] ?? "").split(/\n## |\nSeen, and not a reason/)[0];
  const findings = Number.parseInt(check("findings"), 10) || 0;
  return {
    findings,
    kinds: kindsOf(card, findings),
    clamav: check("ClamAV"),
    osv: check("OSV"),
    yara: check("YARA"),
    emulator: check("dynamic"),
    virustotal: engines ? { malicious: Number(engines[1]), suspicious: Number(engines[2]) } : null,
    reasons: decision
      .split("\n")
      .filter((text) => text.startsWith("- ") && !USUAL.test(text))
      .slice(0, 6)
      .map((text) => plain(text.slice(2).replaceAll("`", ""), 200))
  };
}

/**
 * The row of a pull request without its entry, or null when it is not about an app. A row that has
 * no `blocked` still needs its entry (addEntry).
 */
function rowOf(pull) {
  const files = pull.files.nodes.filter((file) => file.path.startsWith("apps/"));
  if (pull.baseRefName !== "main" || !files.length) return null;
  const [{ path, changeType }] = files;
  const one = pull.changedFiles === 1;
  if (one && changeType === "DELETED") return null;
  const row = {
    pull: pull.number,
    title: plain(pull.title, 120),
    author: plain(pull.author?.login ?? "ghost", 45),
    opened: pull.createdAt,
    draft: pull.isDraft,
    commit: pull.headRefOid
  };
  const blocked = (code) => ({ ...row, blocked: { code, text: BLOCKED[code] } });
  if (!one) return blocked("several");
  const id = ENTRY.exec(path)?.[1];
  if (!id) return blocked("name");
  row.id = id;
  if (changeType !== "ADDED" && changeType !== "MODIFIED") return blocked("renamed");
  row.change = changeType === "ADDED" ? "new" : "update";
  const card = cardOf(pull);
  if (!card) return blocked("not-scanned");
  row.card = readCard(card);
  return row.card ? row : blocked("scan-failed");
}

/** The row with its entry as it is at the row's commit, or with why it has none. */
function addEntry(row, blob) {
  if (blob?.text && !blob.isTruncated && blob.byteSize <= MAX_ENTRY_BYTES) {
    try {
      const entry = JSON.parse(blob.text);
      if (entry?.id === row.id) return { ...row, entry };
    } catch {
      // not JSON
    }
  }
  return { ...row, blocked: { code: "entry", text: BLOCKED.entry } };
}

/** Every row, newest pull request first, and how many pull requests are open. */
async function readPulls(github, at) {
  const pulls = [];
  let after = null;
  let open;
  do {
    const { pullRequests } = (await github.graphql(PULLS, { ...at, after })).repository;
    open = pullRequests.totalCount;
    pulls.push(...pullRequests.nodes);
    after = pullRequests.pageInfo.hasNextPage ? pullRequests.pageInfo.endCursor : null;
  } while (after);
  // Above the limit the oldest stay: a flood of new pull requests pushes nobody out.
  const all = pulls.map(rowOf).filter(Boolean);
  const rows = all.slice(0, MAX_ROWS);
  const ready = rows.filter((row) => !row.blocked);
  for (let from = 0; from < ready.length; from += PAGE) {
    // The commit and the path matched their patterns, so they are safe inside the query.
    const blobs = ready
      .slice(from, from + PAGE)
      .map((row, n) => `e${n}: object(expression: "${row.commit}:apps/${row.id}.json") { ... on Blob { text byteSize isTruncated } }`);
    const { repository } = await github.graphql(
      `query($owner: String!, $repo: String!) { repository(owner: $owner, name: $repo) { ${blobs.join("\n")} } }`,
      at
    );
    ready.slice(from, from + PAGE).forEach((row, n) => {
      rows[rows.indexOf(row)] = addEntry(row, repository[`e${n}`]);
    });
  }
  return { rows: rows.reverse(), left: all.length - rows.length, open };
}

/** The file: one line for each row, so that a person can read it and git stores little. */
function render(rows, left, now) {
  const head = {
    format: 1,
    about: "Apps that wait for a review. Nobody approved them. This file is not signed.",
    made: new Date(now).toISOString(),
    left
  };
  const lines = rows.map((row) => JSON.stringify(row)).join(",\n");
  return `${JSON.stringify(head).slice(0, -1)},"apps":[\n${lines}\n]}\n`;
}

/** From github-script in waiting-list.yml. An error at any step leaves the branch as it is. */
async function update({ github, context, core, now = Date.now }) {
  const { owner, repo } = context.repo;
  const at = { owner, repo };
  const { rows, left, open } = await readPulls(github, at);
  const text = render(rows, left, now());
  const tried = rows.filter((row) => !row.blocked).length;
  core.info(`${open} open pull requests, ${rows.length} rows, ${tried} can be tried, ${Buffer.byteLength(text)} bytes.`);

  // A commit without a parent, so the branch keeps no history. It becomes public with the last call.
  const file = (path, content) => ({ path, mode: "100644", type: "blob", content });
  const tree = await github.rest.git.createTree({ ...at, tree: [file("README.md", README), file("waiting.json", text)] });
  const message = `waiting: ${rows.length} pull requests`;
  const { sha } = (await github.rest.git.createCommit({ ...at, message, tree: tree.data.sha, parents: [] })).data;
  try {
    await github.rest.git.updateRef({ ...at, ref: `heads/${BRANCH}`, sha, force: true });
  } catch (error) {
    // 422: there is no such branch yet. If it was another reason, this call fails too.
    if (error.status !== 422) throw error;
    await github.rest.git.createRef({ ...at, ref: `refs/heads/${BRANCH}`, sha });
  }
}

module.exports = { rowOf, addEntry, update, MAX_ROWS };
