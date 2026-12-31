// scan-pr.sh and rescan.sh with stand-ins for the tools, Docker and YARA.
// Run with: node --test scripts/
"use strict";
const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

// The catalog tools: each kind of download fails once as an outside service does, then works.
const CLI = `
const fs = require("node:fs");
const [command, ...args] = process.argv.slice(2);
if (command === "fetch-artifact" || command === "check-media") {
  if (process.env.REFUSED === command) {
    console.error("https://example.invalid/icon.png: HTTP 503");
    process.exit(1);
  }
  const mark = command + ".tried";
  if (!fs.existsSync(mark)) {
    fs.writeFileSync(mark, "");
    console.error("https://example.invalid/a.wgt: fetch failed");
    process.exit(1);
  }
  const out = args[args.indexOf("--out") + 1];
  if (command === "fetch-artifact") {
    fs.mkdirSync(out, { recursive: true });
    if (process.env.NATIVE) fs.writeFileSync(out + "/liba.so", "\x7fELF");
    if (process.env.DOTNET) {
      const pe = Buffer.alloc(512);
      pe.write("MZ");
      pe.writeUInt32LE(0x80, 0x3c);
      pe.write("PE\0\0", 0x80);
      pe[0x80 + 24 + 96 + 14 * 8] = 1;
      fs.writeFileSync(out + "/App.dll", pe);
    }
  }
}
if (command === "review") {
  fs.writeFileSync(args[args.indexOf("--report") + 1], "reviewed\\n");
  fs.writeFileSync(args[args.indexOf("--decision") + 1], process.env.FINDING ? '{"wouldMerge":false}' : '{"wouldMerge":true}');
}
`;

/** A catalog with the apps `ids`; runs `script` in it, with `standIns` for some of its scripts. Returns its files in out/ by name. */
function run(t, script, ids, more = {}, standIns = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scans-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (name, text, mode) => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text, { mode });
  };
  write("tools/packages/catalog-tools/dist/cli.js", CLI);
  write("bin/docker", "#!/bin/sh\nexit 0\n", 0o755);
  write("bin/yr", "#!/bin/sh\nexit 0\n", 0o755);
  write("yara/rules.yar", "");
  fs.cpSync(__dirname, path.join(dir, "scripts"), { recursive: true });
  for (const [name, text] of Object.entries(standIns)) write(`scripts/${name}`, text);
  for (const id of ids) write(`apps/${id}.json`, JSON.stringify({ id, artifact: { sha256: "aa" } }));
  const env = {
    ...process.env,
    PATH: `${path.join(dir, "bin")}:${process.env.PATH}`,
    TOOLS: path.join(dir, "tools"),
    RUNNER_TEMP: dir,
    RETRY_WAITS: "0",
    CANARY: "1",
    PR_AUTHOR: "canary",
    UPDATE_BOT: "none",
    PR_HEAD_SHA: "a".repeat(40),
    ...more
  };
  const git = (...args) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], { cwd: dir });
  git("init", "-q");
  git("add", "apps");
  git("commit", "-q", "-m", "apps");
  const result = spawnSync("bash", [`scripts/${script}`], { cwd: dir, env, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return Object.assign((name) => fs.readFileSync(path.join(dir, "out", name), "utf8"), { dir, log: result.stdout });
}

test("a download that fails once does not end the scan of an app", (t) => {
  assert.equal(run(t, "scan-pr.sh", ["some-app"])("report.md"), "# Entry `some-app`\n\nreviewed\n");
});

// scan.yml's last step, which makes the job red: its own command, run in the scan's folder.
const lastStep = (dir) =>
  spawnSync("bash", ["-e", "-c", /- name: Every entry was scanned to its end\n +run: (.+)/.exec(
    fs.readFileSync(path.join(__dirname, "../.github/workflows/scan.yml"), "utf8"))[1]], { cwd: dir }).status;

test("an icon that no try could fetch makes the scan red, and the report says that it did not finish", (t) => {
  const out = run(t, "scan-pr.sh", ["some-app"], { REFUSED: "check-media" });
  assert.match(out("report.md"), /^# Entry `some-app`\n\n\*\*The scan of this entry did not finish\.\*\* The icon[^]*HTTP 503/);
  assert.equal(JSON.parse(out("decision.json")).finished, false);
  assert.equal(lastStep(out.dir), 1);
  // rerun.yml runs the job once more when it sees this error.
  assert.match(out.log, /^::error title=outside service::/m);
});

test("a finding alone keeps the scan green", (t) => {
  const out = run(t, "scan-pr.sh", ["some-app"], { FINDING: "1" });
  const decision = JSON.parse(out("decision.json"));
  assert.deepEqual([decision.label, decision.finished], ["needs-review", true]);
  assert.equal(lastStep(out.dir), 0);
});

const PUBLIC = `echo '{"release":"1","matches":[{"rule":"Known_Bad","file":"liba.so","sha256":"${"ab".repeat(32)}"}]}'\n`;

test("the public rules read a package with a native file, and their matches are YARA's like our own", (t) => {
  const out = run(t, "scan-pr.sh", ["some-app"], { NATIVE: "1" }, { "scan-yara-public.sh": PUBLIC });
  assert.equal(JSON.parse(out("some-app.yara-public.json")).matches[0].rule, "Known_Bad");
  assert.equal(fs.readFileSync(path.join(out.dir, "work/some-app/yara.txt"), "utf8"), `Known_Bad\tliba.so\t${"ab".repeat(8)}\n`);
});

test("public rules that could not run leave the scan of the app not finished", (t) => {
  const out = run(t, "scan-pr.sh", ["some-app"], { NATIVE: "1" }, { "scan-yara-public.sh": "echo no rules >&2\nexit 1\n" });
  assert.match(out("report.md"), /did not finish\.\*\* YARA could not scan the package:\n\n {4}no rules/);
  assert.equal(JSON.parse(out("decision.json")).finished, false);
});

const NONE = `echo '{"release":"1","matches":[]}'\n`;

test("the .NET code of a native app is read, and one that cannot be read leaves its scan not finished", (t) => {
  const reads = { "scan-yara-public.sh": NONE, "scan-dotnet.sh": 'echo "$2" > "$1.capa.json"\n' };
  const out = run(t, "scan-pr.sh", ["some-app"], { DOTNET: "1" }, reads);
  assert.equal(out("some-app.capa.json"), "work/some-app/new\n");
  assert.equal(JSON.parse(out("decision.json")).finished, true);
  const fails = { ...reads, "scan-dotnet.sh": "echo capa does not run\nexit 1\n" };
  const failed = run(t, "scan-pr.sh", ["some-app"], { DOTNET: "1" }, fails);
  assert.match(failed("report.md"), /did not finish\.\*\* The \.NET code could not be read:\n\n {4}capa does not run/);
  assert.equal(JSON.parse(failed("decision.json")).finished, false);
});

test("a download that fails once does not leave an app out of the weekly re-scan", (t) => {
  assert.deepEqual(JSON.parse(run(t, "rescan.sh", ["some-app"])("rescan.json")), { matches: [], unfetched: [] });
});
