// Run with: node --test scripts/
"use strict";
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { rowOf, addEntry, collect, update, MAX_ROWS } = require("./waiting-list.js");

const HEAD = "a".repeat(40);
const NOW = Date.parse("2026-12-22T12:00:00Z");

// Pull request 141's review card, shortened.
const card = [
  "<!-- tizenshelf-scan -->",
  "# Entry `camera-pip`",
  "",
  "privileges +5 −0 · hosts +1 −0 · findings 6 (**6 new**) · ClamAV clean · OSV clean · YARA no new match · dynamic **findings** · rebuild no recipe",
  "",
  "## Decision",
  "",
  "**Needs a person.**",
  "",
  "- This is a new app, so a person has to review it first.",
  "- The dynamic run found: `undeclared-host at +0 days`.",
  "",
  "Seen, and not a reason to wait:",
  "",
  "- It reaches the home network: `camera.local`.",
  "",
  "## Findings",
  "",
  "- `loopback`: 3, **3 new**",
  "  - **new** `js/app.js:1`: `- `eval`: 9`",
  "- `a-new-rule`: 2, **2 new**",
  "",
  "## VirusTotal",
  "",
  "- `camera-pip`: uploaded for this scan, no detection: 0 malicious, 1 suspicious, 61 undetected, 0 harmless ([report](https://www.virustotal.com/)).",
  "",
  `_Head ${HEAD}. **Approve this pull request to merge it**: it merges once every check passed._`
].join("\n");

const comment = (body, login = "github-actions", type = "Bot") => ({ author: { __typename: type, login }, body });
const file = (path, changeType = "ADDED") => ({ path, changeType });
const pull = (change = {}) => ({
  number: 141,
  title: "build(catalog): add camera-pip",
  createdAt: "2026-12-14T08:00:00Z",
  isDraft: false,
  baseRefName: "main",
  headRefOid: HEAD,
  changedFiles: change.files?.length ?? 1,
  author: { login: "someone" },
  commits: { nodes: [{ commit: { oid: HEAD, status: { context: { state: "SUCCESS" } } } }] },
  ...change,
  files: { nodes: change.files ?? [file("apps/camera-pip.json")] },
  comments: { nodes: change.comments ?? [comment(card)] }
});
const code = (change) => rowOf(pull(change)).blocked?.code;

test("a scanned app has its card in short and nothing that blocks it", () => {
  assert.deepEqual(rowOf(pull()), {
    pull: 141,
    title: "build(catalog): add camera-pip",
    author: "someone",
    opened: "2026-12-14T08:00:00Z",
    draft: false,
    commit: HEAD,
    id: "camera-pip",
    change: "new",
    card: {
      findings: 6,
      // the card names five of the six, one rule is unknown: no finding is lost
      kinds: { loopback: 3, other: 3 },
      clamav: "clean",
      osv: "clean",
      yara: "no new match",
      emulator: "findings",
      emulatorKinds: { "undeclared-host": 1 },
      virustotal: { malicious: 0, suspicious: 1 },
      reasons: ["The dynamic run found: undeclared-host at +0 days."]
    }
  });
  assert.equal(rowOf(pull({ files: [file("apps/camera-pip.json", "MODIFIED")] })).change, "update");
});

test("a card with a line for each finding gives the same kinds", () => {
  const lines = "- **new** `eval` in `a.js:1`: `eval(`\n- `eval` in `b.js:2`: `eval(`\n- `__proto__` in `c.js:3`: `x`";
  const old = card.replace(/- `loopback`[^]*?\n\n/, `${lines}\n\n`).replace("findings 6 (**6 new**)", "findings 3");
  assert.deepEqual(rowOf(pull({ comments: [comment(old)] })).card.kinds, { eval: 2, other: 1 });
});

test("the emulator's findings count the clock settings, also past the card's 50 lines", () => {
  const kinds = (reason, lines = "") => {
    const text = card.replace(/- The dynamic run found: .*/, reason).replace("## VirusTotal", `${lines}\n## VirusTotal`);
    return rowOf(pull({ comments: [comment(text)] })).card.emulatorKinds;
  };
  const line = "  - `crash` at +0 days: `sdbd at +90 days`";
  assert.deepEqual(kinds("- The dynamic run found: `crash at +0 days`, `crash at +30 days`, `cpu-hog at +0 days`.", `${line}\n${line}`), { crash: 2, "cpu-hog": 1 });
  assert.deepEqual(kinds("- The dynamic run found: `a-new-kind at +0 days`."), { other: 1 });
  assert.deepEqual(kinds("- Something else."), { other: 1 });
});

test("a pull request that offers no app to try is left out", () => {
  assert.equal(rowOf(pull({ files: [file("README.md")] })), null);
  assert.equal(rowOf(pull({ files: [file("apps/camera-pip.json", "DELETED")] })), null);
  assert.equal(rowOf(pull({ baseRefName: "other" })), null);
});

test("an app that cannot be tried says why", () => {
  assert.equal(code({ files: [file("apps/one.json"), file("apps/two.json")] }), "several");
  assert.equal(code({ files: [file("apps/one.json"), file("scripts/scan-pr.sh", "MODIFIED")] }), "several");
  assert.equal(code({ files: [file('apps/a") { x } #.json')] }), "name");
  assert.equal(code({ files: [file("apps/new-name.json", "RENAMED")] }), "renamed");
  assert.equal(code({ comments: [comment(card.replace(/^privileges.*$/m, "The artifact could not be fetched"))] }), "scan-failed");
});

test("only the bot's card for exactly the newest commit counts", () => {
  // a force push: the card and its status are the old commit's
  const pushed = "b".repeat(40);
  assert.equal(code({ headRefOid: pushed }), "not-scanned");
  assert.equal(code({ headRefOid: pushed, commits: { nodes: [{ commit: { oid: pushed, status: null } }] } }), "not-scanned");
  assert.equal(code({ comments: [comment(card.replace(HEAD, pushed))] }), "not-scanned");
  assert.equal(code({ comments: [comment(card, "github-actions", "User")] }), "not-scanned");
  assert.equal(code({ comments: [comment(card, "another-app")] }), "not-scanned");
  assert.equal(code({ comments: [comment("a stranger was first", "x", "User"), comment(card)] }), undefined);
});

test("a deleted account, a draft and a long title with markup are plain, bounded rows", () => {
  const row = rowOf(pull({ author: null, isDraft: true, title: `<img src=x>\u202e\n${"é".repeat(5000)}` }));
  assert.equal(row.author, "ghost");
  assert.equal(row.draft, true);
  assert.equal(row.blocked, undefined);
  assert.equal([...row.title].length, 120);
  assert.match(row.title, /^<img src=x> é+$/);
});

test("an entry that is not the one the file names is not listed", () => {
  const row = { id: "camera-pip" };
  const blob = (text, more) => ({ text, byteSize: text?.length ?? 0, isTruncated: false, ...more });
  const good = '{"id":"camera-pip","name":"Camera"}';
  assert.deepEqual(addEntry(row, blob(good)).entry, { id: "camera-pip", name: "Camera" });
  for (const bad of [null, blob(null), blob("{"), blob("null"), blob('{"id":"nuvio"}'), blob(good, { byteSize: 40000 }), blob(good, { isTruncated: true })]) {
    const result = addEntry(row, bad);
    assert.equal(result.blocked.code, "entry");
    assert.equal(result.entry, undefined);
  }
});

// GitHub as update() sees it; `wrote` collects the calls that write, `fail` names one that fails.
function world({ pulls = [pull()], entry = {}, tree, fail, status = 502 } = {}) {
  const wrote = [];
  const write = (name) => async (call) => {
    if (fail === name) throw Object.assign(new Error(name), { status });
    wrote.push({ name, ...call });
    return { data: { sha: `${name}-sha` } };
  };
  const github = {
    graphql: async (query, { after }) => {
      if (!query.includes("pullRequests")) {
        if (fail === "entries") throw new Error(fail);
        const names = [...query.matchAll(/(e\d+): object\(expression: "[0-9a-f]{40}:apps\/([a-z0-9-]+)\.json"/g)];
        return { repository: Object.fromEntries(names.map(([, name, id]) => [name, { text: JSON.stringify({ id, ...entry[id] }), byteSize: 20, isTruncated: false }])) };
      }
      if (fail === "second page" && after) throw new Error(fail);
      const from = Number(after ?? 0);
      const pageInfo = { hasNextPage: from + 50 < pulls.length, endCursor: String(from + 50) };
      return { repository: { pullRequests: { totalCount: pulls.length, pageInfo, nodes: pulls.slice(from, from + 50) } } };
    },
    paginate: async (method, { issue_number }) => {
      assert.equal(method, "listComments");
      return [...Array.from({ length: 30 }, () => ({ user: { login: "x", type: "User" }, body: "hello" })),
        { user: { login: "github-actions[bot]", type: "Bot" }, body: issue_number === 1 ? card : "" }];
    },
    rest: { issues: { listComments: "listComments" }, git: Object.fromEntries(["createBlob", "createTree", "createCommit", "updateRef", "createRef"].map((name) => [name, write(name)])) }
  };
  github.rest.git.getTree = async () => {
    if (!tree) throw Object.assign(new Error("Not Found"), { status: 404 });
    return { data: { tree: tree.map((name) => ({ path: name, type: "blob", sha: `old ${name}` })) } };
  };
  const outputs = {};
  const core = { info() {}, warning() {}, setOutput: (name, value) => void (outputs[name] = value) };
  const input = { github, context: { repo: { owner: "tizenshelf", repo: "tizenshelf-catalog" } }, core };
  const run = (dir) => update({ ...input, dir, now: () => NOW });
  return { run, input, outputs, wrote, names: () => wrote.map((call) => call.name) };
}

test("the card is found below any number of comments", async () => {
  const many = (number) => {
    const row = pull({ number, files: [file(`apps/app-${number}.json`)] });
    return { ...row, comments: { nodes: [comment("hello", "x", "User")], pageInfo: { hasNextPage: true } } };
  };
  const github = world({ pulls: [many(1), many(2)] });
  await github.run();
  const list = JSON.parse(github.wrote[0].tree.find((file) => file.path === "waiting.json").content);
  assert.deepEqual(list.apps.map((row) => [row.pull, row.blocked?.code]), [[2, "not-scanned"], [1, undefined]]);
});

test("every page is read, the newest pull request comes first, and a flood pushes nobody out", async () => {
  const pulls = Array.from({ length: MAX_ROWS + 20 }, (_, n) => pull({ number: n + 1, files: [file(`apps/app-${n + 1}.json`)] }));
  const github = world({ pulls });
  await github.run();
  const [tree, commit, ref] = github.wrote;
  const list = JSON.parse(tree.tree.find((file) => file.path === "waiting.json").content);
  assert.equal(list.format, 1);
  assert.equal(list.apps.length, MAX_ROWS);
  assert.equal(list.left, 20);
  assert.equal(list.apps[0].pull, MAX_ROWS);
  assert.ok(list.apps.every((row) => row.entry.id === row.id && row.id === `app-${row.pull}`));
  assert.equal(list.made, "2026-12-22T12:00:00.000Z");
  assert.deepEqual(commit.parents, []);
  assert.equal(commit.tree, "createTree-sha");
  assert.deepEqual([ref.name, ref.ref, ref.sha, ref.force], ["updateRef", "heads/waiting", "createCommit-sha", true]);
  assert.equal(github.wrote.length, 3);
});

test("an API that fails at any step leaves the published list alone", async () => {
  const pulls = Array.from({ length: 60 }, (_, n) => pull({ number: n + 1 }));
  for (const fail of ["second page", "entries", "createTree", "createCommit", "updateRef"]) {
    const github = world({ pulls, fail });
    await assert.rejects(github.run(), new RegExp(fail));
    assert.ok(!github.names().some((name) => name.endsWith("Ref")), fail);
  }
});

test("the first run makes the branch", async () => {
  const github = world({ fail: "updateRef", status: 422 });
  await github.run();
  const made = github.wrote.at(-1);
  assert.deepEqual([made.name, made.ref, made.sha], ["createRef", "refs/heads/waiting", "createCommit-sha"]);
});

// Four apps without an icon: a picture on the branch, a new one, a wrong one, one refused before.
const hash = (letter) => letter.repeat(64);
const shot = (sha256) => ({ screenshots: [{ url: "https://example.org/1.jpg", sha256 }] });
const four = {
  pulls: ["one", "two", "three", "four"].map((id, n) => pull({ number: n + 1, files: [file(`apps/app-${id}.json`)] })),
  entry: { "app-one": shot(hash("1")), "app-two": shot(hash("2")), "app-three": shot(hash("3")), "app-four": shot(hash("4")) },
  tree: ["waiting.json", `pictures/${hash("1")}.jpg`, `pictures/${hash("4")}.refused`, `pictures/${hash("9")}.jpg`]
};
const small = Buffer.from("ffd8ffc0000b080064006401011100ffda0008010100003f0000ffd9", "hex");

test("the branch keeps its pictures, takes new ones that are right and drops those of apps that left", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "waiting-"));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  fs.writeFileSync(path.join(dir, `${hash("2")}.jpg`), small);
  fs.writeFileSync(path.join(dir, `${hash("3")}.jpg`), "<html>");
  fs.writeFileSync(path.join(dir, `${hash("8")}.jpg`), small); // nobody asked for this one
  const github = world(four);
  await github.run(dir);
  const { tree } = github.wrote.find((call) => call.name === "createTree");
  assert.deepEqual(tree.slice(2).map((entry) => [entry.path, entry.sha]).sort(), [
    [`pictures/${hash("1")}.jpg`, `old pictures/${hash("1")}.jpg`],
    [`pictures/${hash("2")}.jpg`, "createBlob-sha"],
    [`pictures/${hash("4")}.refused`, `old pictures/${hash("4")}.refused`]
  ]);
  const { apps } = JSON.parse(tree[1].content);
  assert.deepEqual(apps.map((row) => row.picture), [undefined, undefined, `pictures/${hash("2")}.jpg`, `pictures/${hash("1")}.jpg`]);
});

test("without new pictures no browser is asked for, and a wrong one is only left out", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "waiting-"));
  const before = process.cwd();
  process.chdir(dir);
  t.after(() => {
    process.chdir(before);
    fs.rmSync(dir, { recursive: true });
  });
  const made = world({ ...four, tree: ["1", "2", "3", "4"].map((n) => `pictures/${hash(n)}.jpg`) });
  await collect({ ...made.input, fetchFile: () => assert.fail("nothing to fetch") });
  assert.deepEqual(made.outputs, { draw: "false", new: "false" });

  const svg = Buffer.from("<svg/>");
  const good = small;
  const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
  const entry = { "app-one": shot(sha(good)), "app-two": shot(sha(svg)), "app-three": shot(hash("3")) };
  const files = [good, svg, good];
  const github = world({ pulls: four.pulls, entry });
  await collect({ ...github.input, fetchFile: async () => new Response(files.pop()) });
  assert.deepEqual(github.outputs, { draw: "true", new: "true" });
  assert.deepEqual(fs.readdirSync("new"), [sha(good)]);
  assert.deepEqual(fs.readdirSync("small"), [`${sha(svg)}.refused`]);
});
