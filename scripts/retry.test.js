// retry.sh tries again only what failed as an outside service fails, and says so at the end.
// Run with: node --test scripts/
"use strict";
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

// The shell gets fixed text only: the script by its name, from its own folder, and anything from
// outside (a path) as an argument: $1, $2...
const run = (waits, shell, ...args) =>
  spawnSync("bash", ["retry.sh", "bash", "-c", shell, "bash", ...args], {
    cwd: __dirname,
    encoding: "utf8",
    env: { ...process.env, RETRY_WAITS: waits }
  });
const retry = (shell, ...args) => run("0 0", shell, ...args);

test("a refusal is tried three times and ends as an outside-service error", () => {
  const r = retry('echo "Received status code 429 Too Many Requests"; exit 3');
  assert.equal(r.status, 3);
  assert.equal(r.stdout.match(/^Received status code 429/gm).length, 3);
  assert.match(r.stdout, /::error title=outside service::.* failed 3 times/);
});

test("GitHub's server error on a push is tried again", () => {
  const r = retry('echo "remote: fatal error in commit_refs_rules"; exit 1');
  assert.equal(r.stdout.match(/^remote: fatal error/gm).length, 3);
});

test("a server error as curl and git word it is tried again, a missing page is not", () => {
  const r = retry('echo "fatal: unable to access: The requested URL returned error: 503"; exit 128');
  assert.equal(r.stdout.match(/^fatal: unable to access/gm).length, 3);
  const wrong = retry('echo "fatal: unable to access: The requested URL returned error: 404"; exit 128');
  assert.equal(wrong.stdout.match(/^fatal: unable to access/gm).length, 1);
});

test("GitHub's token service answering text instead of a token is marked for rerun.yml", () => {
  const r = run("", "echo \"getting key from Fulcio: fetching ambient OIDC credentials: invalid character 'u' looking for beginning of value\"; exit 1");
  assert.match(r.stdout, /::error title=outside service::/);
});

test("Docker Hub's refusal of a pull is tried again", () => {
  const r = retry('echo "Error response from daemon: toomanyrequests: You have reached your pull rate limit."; exit 1');
  assert.equal(r.stdout.match(/^Error response from daemon/gm).length, 3);
});

test("a failure of another kind is not tried again", () => {
  const r = retry('echo "sha256sum: WARNING: 1 computed checksum did NOT match"; exit 2');
  assert.equal(r.status, 2);
  assert.equal(r.stdout.match(/^sha256sum/gm).length, 1);
  assert.doesNotMatch(r.stdout, /outside service/);
});

test("a command that comes through on a later try passes", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "retry-"));
  try {
    const mark = path.join(dir, "tried");
    const r = retry(
      '[ -e "$1" ] && exit 0; touch "$1"; echo "npm error code ETIMEDOUT"; exit 1',
      mark
    );
    assert.equal(r.status, 0);
    assert.match(r.stdout, /trying again/);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

test("with no waits, a refusal runs once and is marked for rerun.yml", () => {
  const r = run("", 'echo "HTTP 503 Service Unavailable"; exit 4');
  assert.equal(r.status, 4);
  assert.equal(r.stdout.match(/^HTTP 503/gm).length, 1);
  assert.match(r.stdout, /::error title=outside service::.* failed 1 times/);
});
