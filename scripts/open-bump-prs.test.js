// The update bot's script, run whole in a repository of its own. A stand-in `gh` answers from that
// repository and writes down what it was asked to change. Nothing leaves this machine.
"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const BOT = 7;

const GH = `#!/usr/bin/env node
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const git = (...list) => execFileSync("git", list, { encoding: "utf8" });
const log = (line) => fs.appendFileSync(process.env.GH_LOG, line + "\\n");
if (args[0] === "pr") {
  log(args[1] === "close" ? "close " + args[2] + ": " + flag("--comment") : "create " + flag("--title"));
  if (args[1] === "create") console.log("https://github.com/o/r/pull/9");
  process.exit(0);
}
const at = args.find((arg) => arg.startsWith("repos/"));
if (flag("-X") === "PUT") log("commit " + at);
let answer = { sha: "f", object: { sha: "f" } };
if (at.includes("/pulls?")) answer = JSON.parse(process.env.PULLS);
else if (at.endsWith("/reviews")) answer = [];
else if (at.endsWith("/git/ref/heads/main")) answer = { object: { sha: git("rev-parse", "main").trim() } };
else if (at.includes("/contents/apps?")) answer = git("ls-tree", "--name-only", "main:apps").trim().split("\\n").map((name) => ({ name }));
else if (args.includes("Accept: application/vnd.github.raw")) {
  const [, file, ref] = /contents\\/(.+)\\?ref=(.+)$/.exec(at);
  if (file === "apps/broken.json") { console.error("gh: Server Error (HTTP 502)"); process.exit(1); }
  process.stdout.write(git("show", ref + ":" + file));
  process.exit(0);
}
if (flag("--jq")) process.stdout.write(execFileSync("jq", ["-r", flag("--jq")], { input: JSON.stringify(answer) }));
`;

/** Runs the script on main's entries `listed`, after the bump wrote `bumped`; `open` are the bot's pull requests. */
function run({ listed, bumped, open }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bump-"));
  const repo = path.join(dir, "repo");
  const git = (...args) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], { encoding: "utf8" }).trim();
  const write = (entries) => {
    for (const [id, tag] of Object.entries(entries)) {
      fs.writeFileSync(path.join(repo, "apps", id + ".json"), JSON.stringify({ id, source: { tag } }, null, 2) + "\n");
    }
  };
  try {
    fs.mkdirSync(path.join(repo, "apps"), { recursive: true });
    fs.mkdirSync(path.join(dir, "bin"));
    fs.writeFileSync(path.join(dir, "bin", "gh"), GH, { mode: 0o755 });
    git("init", "-q", "-b", "main");
    write(listed);
    git("add", "-A");
    git("commit", "-qm", "main");
    const pulls = open.map(({ number, id, tag, user = BOT }) => {
      git("checkout", "-q", "-b", `bump/${id}-${tag}`, "main");
      write({ [id]: tag });
      git("add", "-A");
      git("commit", "-q", "--allow-empty", "-m", tag);
      const head = { ref: `bump/${id}-${tag}`, sha: git("rev-parse", "HEAD") };
      return { number, user: { id: user }, head, title: `bump(${id}): ${tag}` };
    });
    git("checkout", "-q", "main");
    write(bumped);
    const log = path.join(dir, "log");
    fs.writeFileSync(log, "");
    const { status, stdout, stderr } = spawnSync("bash", [path.join(__dirname, "open-bump-prs.sh")], {
      cwd: repo,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: path.join(dir, "bin") + path.delimiter + process.env.PATH,
        TMPDIR: dir,
        UPDATE_BOT: "bot", UPDATE_BOT_ID: String(BOT), GH_TOKEN: "none", REPO: "o/r", BASE: "main",
        GH_LOG: log,
        PULLS: JSON.stringify(pulls),
        // The script asks GitHub which branches exist: this repository answers.
        GIT_CONFIG_COUNT: "1",
        GIT_CONFIG_KEY_0: `url.${repo}.insteadOf`,
        GIT_CONFIG_VALUE_0: "https://x-access-token:none@github.com/o/r.git",
      },
    });
    return { status, output: stdout + stderr, did: fs.readFileSync(log, "utf8").trim().split("\n").filter(Boolean) };
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
}

test("a removed app's update is closed, and one app's fault stops no other", () => {
  const { status, output, did } = run({
    listed: { broken: "v1", demo: "v1", same: "v2" },
    bumped: { broken: "v2", demo: "v3" },
    open: [
      { number: 1, id: "gone", tag: "v2" },
      { number: 2, id: "broken", tag: "v2" },
      { number: 3, id: "same", tag: "v2" },
      { number: 4, id: "demo", tag: "v2" },
      { number: 5, id: "gone", tag: "v9", user: 8 },
    ],
  });
  assert.deepEqual(did, [
    "close 1: main does not list this app any more.",
    "close 3: main has this version already.",
    "commit repos/o/r/contents/apps/demo.json",
    "create bump(demo): v3",
    "close 4: Replaced by #9, a newer version of the same app.",
  ], output);
  assert.equal(status, 1, "the run is red for the app that failed");
  assert.match(output, /::error::No update could be offered for: broken/);
});

test("with nothing new the run is green and changes nothing", () => {
  const { status, output, did } = run({ listed: { demo: "v1" }, bumped: {}, open: [{ number: 4, id: "demo", tag: "v2" }] });
  assert.equal(status, 0, output);
  assert.deepEqual(did, []);
});
