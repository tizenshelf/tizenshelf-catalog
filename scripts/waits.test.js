// Run with: node --test scripts/
"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { reasonOf, body } = require("./waits.js");

// The end of pull request 108's review card, as report.yml wrote it.
const card = [
  "<!-- tizenshelf-scan -->",
  "## Decision",
  "",
  "**Needs a person.**",
  "",
  "- The scan found 1 new finding(s): `binary-data`.",
  "- It starts reaching the home network (`10.0.0.1`).",
  "",
  "## Findings",
  "",
  "- **new** `binary-data` in `ffmpeg-core.wasm`",
  "",
  "**Not merged automatically:**",
  "",
  "- Automatic merging is switched off (the repository variable AUTO_MERGE_ENABLED is not true).",
  "- The scan says a person has to decide (see the report above).",
  "",
  "_Head 1234. **Approve this pull request to merge it**: it merges once every check passed._"
].join("\n");

test("one line per waiting update, its reason taken from the card, the switch left out", () => {
  const now = Date.parse("2026-12-12T12:00:00Z");
  const text = body(
    [
      { number: 158, title: "bump(openiptv): 2.1.2", createdAt: "2026-12-12T06:00:00Z", card: card.replace("- The scan says a person has to decide (see the report above).\n", "") },
      { number: 108, title: "bump(nuvio): 1.5.7", createdAt: "2026-12-10T00:00:00Z", card },
      { number: 160, title: "bump(x): `1`\nok", createdAt: "2026-12-12T11:00:00Z", card: undefined }
    ],
    now
  );
  assert.equal(
    text,
    "- #108 `bump(nuvio): 1.5.7`, 60 h: The scan found 1 new finding(s): `binary-data`. It starts reaching the home network (`10.0.0.1`).\n" +
      "- #158 `bump(openiptv): 2.1.2`, 6 h: Every check passed: it waits only for the switch (AUTO_MERGE_ENABLED) or your approval.\n" +
      "- #160 `bump(x):  1 ok`, 1 h: No review card yet: the scan has not reported.\n\n" +
      "This list changes by itself every hour. Approve a pull request to merge it.\n"
  );
  assert.equal(body([], now), "Nothing waits for you.\n");
  // A cleared update that is still open: never "merges next", the card is out of date.
  const cleared = card.replace(/\*\*Not merged[^]*$/, "_It merges next._");
  assert.match(reasonOf(cleared, true), /^Every check passed, but main moved since the scan/);
  assert.match(reasonOf(cleared, false), /did not merge: read the merge job/);
});
