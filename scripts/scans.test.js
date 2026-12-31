// scan-pr.sh and rescan.sh with stand-ins for the tools, Docker and YARA.
// Run with: node --test scripts/
"use strict";
const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const { createHash } = require("node:crypto");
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
    if (args.includes("--keep")) fs.writeFileSync(args[args.indexOf("--keep") + 1], "");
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
  write("bin/gh", `#!/bin/sh\n${more.GH ?? "exit 1"}\n`, 0o755);
  write("yara/rules.yar", "");
  fs.cpSync(__dirname, path.join(dir, "scripts"), { recursive: true });
  for (const [name, text] of Object.entries(standIns)) write(`scripts/${name}`, text);
  for (const id of ids) write(`apps/${id}.json`, JSON.stringify({ id, kind: more.KIND, source: { repo: "a/b", tag: "v1" }, artifact: { sha256: "aa" } }));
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

// What gh prints for a file that a workflow of the repository a/b built.
const certificate = {
  sourceRepositoryURI: "https://github.com/a/b",
  sourceRepositoryRef: "refs/tags/v1",
  buildSignerURI: "https://github.com/a/b/.github/workflows/release.yml@refs/tags/v1",
  runInvocationURI: "https://github.com/a/b/actions/runs/7/attempts/1",
  runnerEnvironment: "github-hosted",
  sourceRepositoryVisibilityAtSigning: "public"
};
const signed = (more = {}) =>
  `echo '${JSON.stringify([{ verificationResult: { signature: { certificate: { ...certificate, ...more } } } }])}'`;
// The same without an attestation: the release's file, the runs and the jobs, as GitHub's API gives them.
const HASH = createHash("sha256").update("").digest("hex");
const upload = ({ by = 41898282, digest = HASH, at = "2026-12-26T10:00:05Z", group = "GitHub Actions" } = {}) => {
  const say = (value) => `echo '${JSON.stringify(value)}' | jq -c "$4"`;
  const run = {
    id: 7, path: ".github/workflows/build.yml", head_branch: "v1", html_url: "https://github.com/a/b/actions/runs/7",
    run_started_at: "2026-12-26T10:00:00Z", updated_at: "2026-12-26T10:01:00Z", repository: { full_name: "a/b", private: false }
  };
  const release = { assets: [{ digest: `sha256:${digest}`, uploader: { id: by }, created_at: at }] };
  return `case "$2" in
    verify) echo 'Error: HTTP 404: Not Found (https://api.github.com/repos/a/b/attestations/sha256:aa?per_page=30)' >&2; exit 1 ;;
    */releases/tags/v1) ${say(release)} ;;
    */jobs*) ${say({ jobs: [{ runner_name: "one", runner_group_name: group }] })} | tr -d '"' ;;
    */actions/runs*) ${say({ workflow_runs: [run] })} ;;
    *) exit 1 ;;
  esac`;
};

test("a native app's scan says which workflow built it, or that nobody can tell", (t) => {
  const origin = (GH) => JSON.parse(run(t, "scan-pr.sh", ["some-app"], { KIND: "tpk", GH })("some-app.origin.json"));
  assert.deepEqual(origin(signed()), {
    status: "workflow", proof: "attestation", repository: "a/b", workflow: ".github/workflows/release.yml", ref: "refs/tags/v1",
    run: "https://github.com/a/b/actions/runs/7/attempts/1"
  });
  assert.deepEqual(origin(upload()), {
    status: "workflow", proof: "upload", repository: "a/b", workflow: ".github/workflows/build.yml", ref: "v1",
    run: "https://github.com/a/b/actions/runs/7"
  });
  assert.match(origin(upload({ by: 5 })).why, /a person uploaded it/);
  assert.match(origin(upload({ digest: "0".repeat(64) })).why, /does not have this file/);
  assert.match(origin(upload({ at: "2026-12-26T12:00:00Z" })).why, /run that built it cannot be found/);
  assert.match(origin(upload({ group: "Default" })).why, /not built on a computer of GitHub/);
  assert.equal(origin(signed({ runnerEnvironment: "self-hosted" })).status, "unknown");
  assert.equal(origin(signed({ sourceRepositoryVisibilityAtSigning: "private" })).status, "unknown");
});

test("a native app is listed only with the proof of where it was built", (t) => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "origin-"));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  const required = (text) => {
    if (text !== undefined) fs.writeFileSync(path.join(out, "some-app.origin.json"), text);
    return spawnSync("bash", [path.join(__dirname, "require-origin.sh"), out], { encoding: "utf8" });
  };
  assert.equal(required().status, 0, "a web app has no such file");
  assert.equal(required('{"status":"workflow"}').status, 0);
  assert.match(required('{"status":"unknown","why":"nobody knows"}').stdout, /some-app cannot be listed: nobody knows/);
  for (const text of ['{"status":"unknown"}', "{}", "", "broken"]) assert.equal(required(text).status, 1, text);
});

test("a record that does not verify is not taken for no record: the scan did not finish", (t) => {
  const out = run(t, "scan-pr.sh", ["some-app"], { KIND: "tpk", GH: "echo 'Error: verifying failed' >&2; exit 1" });
  assert.match(out("report.md"), /did not finish\.\*\* GitHub could not say where the package was built:\n\n {4}Error: verifying failed/);
});

test("a download that fails once does not leave an app out of the weekly re-scan", (t) => {
  assert.deepEqual(JSON.parse(run(t, "rescan.sh", ["some-app"])("rescan.json")), { matches: [], unfetched: [] });
});
