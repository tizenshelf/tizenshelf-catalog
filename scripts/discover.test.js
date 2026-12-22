// Run with: node --test scripts/
"use strict";
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const test = require("node:test");
const { addPulls, pinFrames, PLACEHOLDER } = require("./discover.js");

test("open and refused pull requests that add an app reach the roster; merged ones do not", () => {
  const pr = (number, ref, state, merged_at = null) => ({ number, head: { ref, repo: { id: 1 } }, base: { repo: { id: 1 } }, state, merged_at });
  const fork = (pull, repo) => ({ ...pull, head: { ...pull.head, repo } });
  assert.deepEqual(
    addPulls(
      [
        pr(1, "bot/feat/add-beam", "open"),
        pr(2, "discover/add-old-app", "closed"),
        pr(3, "discover/add-merged", "closed", "2026-12-01T00:00:00Z"),
        pr(4, "bump/beam-1.2", "open"),
        pr(5, "discover/add-$(id)", "open"),
        // Closed from a fork, or from one that is gone: nobody's refusal.
        fork(pr(6, "add-wanted", "closed"), { id: 2 }),
        fork(pr(7, "add-wanted", "closed"), null),
        fork(pr(8, "add-offered", "open"), { id: 2 }),
      ],
      { 1: "TAGISWILD/beam-tv" },
    ),
    [
      { number: 1, open: true, id: "beam", upstream: "TAGISWILD/beam-tv" },
      { number: 2, open: false, id: "old-app" },
      { number: 8, open: true, id: "offered" },
    ],
  );
});

test("a TizenShelf screenshot is served from the commit that carries its file, and must match it", () => {
  const data = Buffer.from("frame");
  const sha256 = crypto.createHash("sha256").update(data).digest("hex");
  const base = `https://raw.githubusercontent.com/o/c/${PLACEHOLDER}/screenshots`;
  const text = JSON.stringify({
    id: "good-tv",
    screenshots: [
      { url: "https://raw.githubusercontent.com/p/r/abc/a.png", sha256: "d".repeat(64), size: 3, by: "project" },
      { url: `${base}/good-tv/1.jpg`, sha256, size: data.length, by: "tizenshelf" },
    ],
  });
  const commit = "c".repeat(40);
  const out = JSON.parse(pinFrames(text, commit, [{ name: "good-tv/1.jpg", data }]));
  assert.equal(out.screenshots[1].url, `https://raw.githubusercontent.com/o/c/${commit}/screenshots/good-tv/1.jpg`);
  assert.equal(out.screenshots[0].url, "https://raw.githubusercontent.com/p/r/abc/a.png");
  assert.throws(() => pinFrames(text, commit, [{ name: "good-tv/1.jpg", data: Buffer.from("other") }]), /does not match/);
  assert.throws(() => pinFrames(text, commit, []), /has no file/);
  // A frame pinned by an earlier run is kept, not looked for among this run's files.
  assert.deepEqual(JSON.parse(pinFrames(JSON.stringify(out), "b".repeat(40), [])).screenshots, out.screenshots);
  const extra = [{ name: "good-tv/1.jpg", data }, { name: "good-tv/2.jpg", data }];
  assert.throws(() => pinFrames(text, commit, extra), /not in the entry/);
});
