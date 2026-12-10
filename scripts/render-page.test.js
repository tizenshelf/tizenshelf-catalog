// render-page.sh writes the catalog's status page and counts.json from the signed files only,
// and stops on a file that does not match its hash.
// Run with: node --test scripts/
"use strict";
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const repo = path.join(__dirname, "..");
const sha = (text) => crypto.createHash("sha256").update(text).digest("hex");

/** A published site as the publish step leaves it: timestamp, targets list, entry files. */
function site(entries) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "render-page-"));
  fs.mkdirSync(path.join(dir, "targets"));
  const targets = {};
  for (const [name, text] of Object.entries(entries)) {
    targets[name] = { length: text.length, hashes: { sha256: sha(text) } };
    fs.writeFileSync(path.join(dir, "targets", sha(text) + "." + name), text);
  }
  const list = JSON.stringify({
    signed: { _type: "targets", version: 7, targets },
    bundle: { verificationMaterial: { tlogEntries: [{ integratedTime: "1796476144" }] } }
  });
  fs.writeFileSync(path.join(dir, "7.targets.json"), list);
  const meta = { version: 7, length: list.length, hashes: { sha256: sha(list) } };
  fs.writeFileSync(
    path.join(dir, "timestamp.json"),
    JSON.stringify({ signed: { meta: { "targets.json": meta } } })
  );
  return dir;
}

const entry = (id, badge) => JSON.stringify({ id, name: id, badge });
const render = (dir) =>
  spawnSync("bash", [path.join(repo, "scripts", "render-page.sh"), dir], {
    cwd: repo,
    encoding: "utf8"
  });

test("the page shows the signed version and counts, and no app", () => {
  const dir = site({
    "tizenshelf.json": entry("tizenshelf", "reviewed"),
    "a.json": entry("a", "reviewed"),
    "b.json": entry("b", "community"),
    "c.json": entry("c", "verified"),
    "revocations.json": JSON.stringify({ version: 1, revoked: [] })
  });
  const run = render(dir);
  assert.equal(run.status, 0, run.stderr);
  const page = fs.readFileSync(path.join(dir, "index.html"), "utf8");
  assert.match(page, /data-catalog-version="7"\s+data-apps="3"\s+data-reviewed="2"/);
  assert.match(page, /<time datetime="2026-12-05T\d\d:\d\dZ">5 Dec 2026, \d\d:\d\d UTC<\/time>/);
  assert.match(page, /3 apps, 2 reviewed by a person/);
  assert.doesNotMatch(page, /class="apps?"|<img src="https:\/\/raw/);
  assert.match(page, /<title>[^<]{1,60}<\/title>/);
  assert.match(
    fs.readFileSync(path.join(dir, "sitemap.xml"), "utf8"),
    /<url><loc>https:\/\/tizenshelf\.github\.io\/tizenshelf-catalog\/<\/loc><lastmod>2026-12-05<\/lastmod><\/url>/
  );
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "counts.json"), "utf8")), {
    apps: 3,
    reviewed: 2,
    version: 7
  });
});

test("an entry file that differs from its hash stops the page", () => {
  const dir = site({ "a.json": entry("a", "reviewed") });
  const [file] = fs.readdirSync(path.join(dir, "targets"));
  fs.writeFileSync(path.join(dir, "targets", file), entry("a", "verified"));
  const run = render(dir);
  assert.notEqual(run.status, 0);
  assert.equal(fs.existsSync(path.join(dir, "counts.json")), false);
});
