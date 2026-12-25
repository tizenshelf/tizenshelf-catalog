// Run with: node --test scripts/
"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { reasonOf, body, mergeNote, waitOf } = require("./waits.js");
const { blockers, MAIN_MOVED } = require("./merge-gate.js");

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
});

// #310 was listed with two notes of its card as if they were reasons to wait.
test("what the scan only noted is no reason, and every reason of the gate is one", () => {
  const noted = card
    .replace("\n\n## Findings", "\n\nSeen, and not a reason to wait:\n\n- New hosts of domains it already used: `a.example.org`.\n\n## Findings")
    .replace("\n\n_Head", "\n- VirusTotal engines flag a package of this change (see the report above).\n\n_Head");
  assert.equal(
    reasonOf(noted),
    "The scan found 1 new finding(s): `binary-data`. It starts reaching the home network (`10.0.0.1`). " +
      "VirusTotal engines flag a package of this change (see the report above)."
  );
  const long = reasonOf(card.replace("`binary-data`.\n", "`" + "@someone ".repeat(60) + "`.\n"));
  assert.match(long, /`…$/);
  assert.equal(long.split("`").length % 2, 1);
});

// Four versions of StremioK waited for the same four domains; the owner hears it once.
test("the owner is told once per cause, and the card says since when the app waits", async () => {
  const BOT = 7;
  const other = card.replace("`binary-data`.\n", "`eval`.\n");
  const pulls = [];
  const cards = {};
  const add = (number, text, more = {}) => {
    pulls.unshift({ number, title: `bump(app): ${number}`, user: { id: BOT }, created_at: `2026-12-${number}T10:00:00Z`, merged_at: null, ...more });
    cards[number] = text;
  };
  const listComments = () => {};
  const github = {
    rest: { pulls: { list: async () => ({ data: pulls }) }, issues: { listComments } },
    paginate: async (_, { issue_number }) => [
      { user: { type: "User" }, body: card },
      { user: { type: "Bot" }, body: cards[issue_number] }
    ]
  };
  const ask = (number, text, old) =>
    waitOf({ github, owner: "o", repo: "r", botId: BOT, id: "app", number, listed: "1.0", card: text, old });

  const first = await ask(20, card);
  assert.equal(first.note, "");
  assert.equal(
    first.comment,
    "@voidnpe This update waits for you: The scan found 1 new finding(s): `binary-data`. It starts reaching the home network (`10.0.0.1`)."
  );
  // Scanned again with the same result, or with another one.
  assert.equal((await ask(20, card, card)).comment, null);
  assert.match((await ask(20, other, card)).comment, /`eval`/);

  add(20, card);
  // Replaced before it had a card, or cleared: it did not wait. Another app's and a person's do not count.
  add(21, "<!-- tizenshelf-scan -->\n_It merges next._");
  add(22, other, { title: "bump(app-two): 22" });
  add(23, other, { user: { id: 1 } });
  const second = await ask(24, card);
  assert.deepEqual(second, { note: "This app has waited since 2026-12-20 (#20). People still get `1.0`.", comment: null });
  const changed = await ask(24, other);
  assert.match(changed.comment, /`eval`.*\n\nThe version before it, #20, waited too\.$/);

  // A merged update ends the wait: the same cause after it is told again.
  add(24, card, { merged_at: "2026-12-24T12:00:00Z" });
  assert.deepEqual(await ask(25, card), first);
});

// A cleared update whose main moved was listed as "merges next" by the card; the line is now what
// the merge itself would say (merge-gate.js blockers), not the card's hope.
test("a cleared or approved update names what the merge says stops it", () => {
  const cleared = card.replace(/\*\*Not merged[^]*$/, "_It merges next._");
  const done = { checkRuns: [{ name: "required", status: "completed", conclusion: "success" }], card: "success" };
  assert.equal(reasonOf(cleared, blockers({ approved: false, cleared: true, behind: true, ...done })), MAIN_MOVED);
  assert.match(reasonOf(cleared, blockers({ approved: false, cleared: true, behind: false, ...done })), /did not merge: read the merge job/);
  const pending = { checkRuns: [{ name: "gate", status: "queued", conclusion: null }], card: "success" };
  assert.match(reasonOf(card, blockers({ approved: true, cleared: false, behind: true, ...pending })), /`gate` has not finished/);
  assert.match(reasonOf(card, blockers({ approved: false, cleared: false, behind: false, ...done })), /new finding/);
});

// #158 was cleared and its card said "merges in the next minutes"; GitHub refused the merge (a
// ruleset wanted a review). The list must say that, not "nothing stops it".
test("a refusal the merge wrote on this head is the reason", () => {
  const head = "f".repeat(40);
  const note = {
    user: { type: "Bot" },
    body: `<!-- tizenshelf-merge -->\n**Every check passed, not merged** (head ${head}):\n\n- GitHub refused the merge (405): \`Waiting on code owner review\`.`,
  };
  assert.match(reasonOf(card, mergeNote([note], head)), /^GitHub refused the merge \(405\)/);
  assert.deepEqual(mergeNote([note], "e".repeat(40)), []);
  assert.deepEqual(mergeNote([{ ...note, user: { type: "User" } }], head), []);
});
