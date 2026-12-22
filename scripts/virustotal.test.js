// Run with: node --test scripts/
"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const crypto = require("node:crypto");
const { lookup, submit, lookupAll, parse, summarize, main } = require("./virustotal.js");

const HASH = "a".repeat(64);
const stats = (malicious, suspicious = 0) => ({ malicious, suspicious, undetected: 60, harmless: 0, timeout: 1 });
const reply = (status, body) => ({ status, json: async () => (body instanceof Error ? Promise.reject(body) : body) });
const io = (...replies) => {
  const calls = [];
  return {
    calls,
    apiKey: "k",
    sleep: async () => calls.push("sleep"),
    fetch: async (url, init) => {
      calls.push({ url, key: init.headers && init.headers["x-apikey"] });
      const next = replies.shift();
      if (next instanceof Error) throw next;
      return next;
    }
  };
};

test("a lookup asks for the hash only, with the key in a header", async () => {
  const fake = io(reply(200, { data: { attributes: { last_analysis_stats: stats(0) } } }));
  const result = await lookup(HASH, fake);
  assert.deepEqual(result, { status: "clean", stats: { malicious: 0, suspicious: 0, undetected: 60, harmless: 0 } });
  assert.deepEqual(fake.calls, [{ url: "https://www.virustotal.com/api/v3/files/" + HASH, key: "k" }]);
});

test("one malicious or suspicious engine is a detection", async () => {
  assert.equal((await lookup(HASH, io(reply(200, { data: { attributes: { last_analysis_stats: stats(1) } } })))).status, "detected");
  assert.equal((await lookup(HASH, io(reply(200, { data: { attributes: { last_analysis_stats: stats(0, 2) } } })))).status, "detected");
});

test("an unknown hash is not known, never clean; odd answers are errors", async () => {
  assert.deepEqual(await lookup(HASH, io(reply(404))), { status: "unknown" });
  assert.deepEqual(await lookup(HASH, io(reply(401))), { status: "error" });
  const offline = new Error("offline");
  assert.deepEqual(await lookup(HASH, io(offline, offline, offline)), { status: "error" });
  assert.deepEqual(await lookup(HASH, io(reply(200, new Error("not json")))), { status: "error" });
  // Missing or odd counts read as zero, and without one engine's answer there is no analysis.
  assert.deepEqual(await lookup(HASH, io(reply(200, { data: { attributes: { last_analysis_stats: { malicious: "9" } } } }))), {
    status: "unknown",
    stats: { malicious: 0, suspicious: 0, undetected: 0, harmless: 0 }
  });
});

test("a refusal, a server error or a lost connection waits and tries again, three times at most", async () => {
  const fake = io(reply(429), reply(404));
  assert.equal((await lookup(HASH, fake)).status, "unknown");
  assert.equal(fake.calls.filter((c) => c === "sleep").length, 1);
  assert.equal((await lookup(HASH, io(reply(429), reply(429), reply(429)))).status, "error");
  // A broken or unreachable service gets the same tries; a scan's verdict never comes from it.
  assert.equal((await lookup(HASH, io(reply(503), new Error("reset"), reply(404)))).status, "unknown");
  assert.equal((await lookup(HASH, io(reply(502), reply(503), reply(500)))).status, "error");
});

// A package VirusTotal does not know: its public file, the upload's answer, then the analysis.
const PACKAGE = Buffer.from("a widget");
const PACKAGE_HASH = crypto.createHash("sha256").update(PACKAGE).digest("hex");
const URL = "https://github.com/someone/app/releases/download/1.0/app.wgt";
const file = (bytes = PACKAGE) => ({ status: 200, arrayBuffer: async () => bytes });
const queued = reply(200, { data: { id: "an-analysis", type: "analysis" } });
const analysis = (status, stats = {}) =>
  reply(200, { data: { attributes: { status, stats } }, meta: { file_info: { sha256: PACKAGE_HASH } } });
const clean = { malicious: 0, suspicious: 0, undetected: 62, harmless: 0 };

test("an unknown package is uploaded from its public address and its analysis decides", async () => {
  const fake = io(reply(404), file(), queued, analysis("queued"), analysis("completed", clean));
  const result = await lookupAll({ app: PACKAGE_HASH }, fake, { app: URL });
  assert.deepEqual(result, { status: "clean", results: [{ id: "app", hash: PACKAGE_HASH, status: "clean", stats: clean, uploaded: true }] });
  const urls = fake.calls.filter((c) => c !== "sleep").map((c) => [c.url, c.key]);
  assert.deepEqual(urls, [
    ["https://www.virustotal.com/api/v3/files/" + PACKAGE_HASH, "k"],
    [URL, undefined],
    ["https://www.virustotal.com/api/v3/files", "k"],
    ["https://www.virustotal.com/api/v3/analyses/an-analysis", "k"],
    ["https://www.virustotal.com/api/v3/analyses/an-analysis", "k"]
  ]);
  assert.match(summarize(result), /`app`: uploaded for this scan, no detection/);
});

test("an analysis in which no engine answered is not known, never clean", async () => {
  const none = { malicious: 0, suspicious: 0, undetected: 0, harmless: 0, timeout: 70 };
  const listed = reply(200, { data: { attributes: { last_analysis_stats: none } } });
  assert.equal((await lookupAll({ app: PACKAGE_HASH }, io(listed, file(), queued, analysis("completed", clean)), { app: URL })).status, "clean");
  const fake = io(listed, file(), queued, ...Array.from({ length: 30 }, () => analysis("completed", none)));
  assert.equal((await lookupAll({ app: PACKAGE_HASH }, fake, { app: URL })).status, "unknown");
});

test("an uploaded package that an engine flags is a detection", async () => {
  const fake = io(file(), queued, analysis("completed", { ...clean, malicious: 1 }));
  assert.equal((await submit(PACKAGE_HASH, URL, fake)).status, "detected");
});

test("an analysis that does not finish in 30 minutes stays not known", async () => {
  const fake = io(file(), queued, ...Array.from({ length: 30 }, () => analysis("in-progress")));
  const result = await submit(PACKAGE_HASH, URL, fake);
  assert.deepEqual(result, { status: "unknown", uploaded: true });
  assert.equal(fake.calls.filter((c) => c === "sleep").length, 30);
  assert.match(summarize({ status: "unknown", results: [{ id: "app", hash: PACKAGE_HASH, ...result }] }), /not analysed within 30 minutes/);
});

test("only the file with the pinned hash goes up, from an https address", async () => {
  for (const [url, answers] of [
    [URL, [file(Buffer.from("another file"))]],
    [URL, [reply(404)]],
    [URL, [new Error("offline")]],
    ["http://example.com/app.wgt", []],
    [undefined, []]
  ]) {
    const fake = io(...answers);
    assert.deepEqual(await submit(PACKAGE_HASH, url, fake), { status: "unknown" });
    assert.ok(!fake.calls.some((c) => c.url && c.url.startsWith("https://www.virustotal.com/")));
  }
  // An analysis of another file, or a refused upload, is an error.
  assert.equal((await submit(PACKAGE_HASH, URL, io(file(), reply(400)))).status, "error");
  const other = reply(200, { data: { attributes: { status: "completed", stats: clean } }, meta: { file_info: { sha256: HASH } } });
  assert.equal((await submit(PACKAGE_HASH, URL, io(file(), queued, other))).status, "error");
});

test("without a key nothing is asked", async () => {
  const fake = io();
  assert.deepEqual(await lookupAll({ app: HASH }, { ...fake, apiKey: "" }), { status: "not-configured", results: [] });
  assert.equal(fake.calls.length, 0);
});

test("the overall status: a detection wins, then an error, then a package VirusTotal does not know", async () => {
  const clean = reply(200, { data: { attributes: { last_analysis_stats: stats(0) } } });
  const bad = reply(200, { data: { attributes: { last_analysis_stats: stats(3) } } });
  assert.equal((await lookupAll({ one: HASH, two: HASH }, io(clean, reply(404)))).status, "unknown");
  assert.equal((await lookupAll({ one: HASH, two: HASH }, io(clean, clean))).status, "clean");
  assert.equal((await lookupAll({ one: HASH, two: HASH }, io(reply(404), reply(401)))).status, "error");
  assert.equal((await lookupAll({ one: HASH, two: HASH }, io(reply(401), bad))).status, "detected");
  assert.equal((await lookupAll({ one: HASH, two: HASH }, io(clean, reply(401)))).status, "error");
  assert.equal((await lookupAll({}, io())).status, "error");
});

test("a bad id or hash is never sent", async () => {
  const fake = io();
  const result = await lookupAll({ "../x": HASH, app: "nothex" }, fake);
  assert.equal(fake.calls.length, 0);
  assert.deepEqual(result.results, [
    { id: "?", hash: "", status: "error" },
    { id: "app", hash: "", status: "error" }
  ]);
});

test("parse keeps only known shapes", () => {
  assert.deepEqual(parse("not json"), { status: "error", results: [] });
  const good = { status: "unknown", results: [{ id: "app", hash: HASH, status: "unknown" }] };
  assert.deepEqual(parse(JSON.stringify(good)), good);
  assert.deepEqual(parse('{"status":"great","results":[]}'), { status: "error", results: [] });
  assert.deepEqual(parse('{"status":"clean"}'), { status: "error", results: [] });
  assert.deepEqual(
    parse(JSON.stringify({ status: "clean", results: [{ id: "a<b>", hash: "x", status: "fine", stats: { malicious: 2 } }, null] })),
    {
      status: "clean",
      results: [
        { id: "?", hash: "", status: "error", stats: { malicious: 2, suspicious: 0, undetected: 0, harmless: 0 } },
        { id: "?", hash: "", status: "error" }
      ]
    }
  );
});

test("the summary names every package and links its report", () => {
  assert.equal(summarize({ status: "not-configured", results: [] }), "VirusTotal: not configured.\n");
  const text = summarize({
    status: "detected",
    results: [
      { id: "one", hash: HASH, status: "detected", stats: { malicious: 2, suspicious: 1, undetected: 50, harmless: 0 } },
      { id: "two", hash: HASH, status: "clean", stats: { malicious: 0, suspicious: 0, undetected: 60, harmless: 3 } },
      { id: "three", hash: HASH, status: "unknown" },
      { id: "four", hash: "", status: "error" }
    ]
  });
  assert.match(text, /uploaded from its public address/);
  assert.match(text, /`one`: \*\*detected\*\*: 2 malicious, 1 suspicious, 50 undetected, 0 harmless \(\[report\]\(https:\/\/www\.virustotal\.com\/gui\/file\/a{64}\)\)/);
  assert.match(text, /`two`: no detection/);
  assert.match(text, /`three`: not known to VirusTotal, and not uploaded/);
  assert.match(text, /`four`: the lookup failed/);
  assert.match(summarize({ status: "error", results: [] }), /No package was looked up/);
});

test("main prints not configured without the key, and the summary with it", async () => {
  const logs = [];
  const quiet = { ...io(), log: (text) => logs.push(text) };
  assert.equal((await main({ HASHES: JSON.stringify({ app: HASH }) }, quiet)).status, "not-configured");
  assert.deepEqual(logs, ["VirusTotal: not configured"]);
  const fake = { ...io(reply(404)), log: (text) => logs.push(text) };
  assert.equal((await main({ HASHES: JSON.stringify({ app: HASH }), VT_API_KEY: "k" }, fake)).status, "unknown");
  assert.match(logs[1], /`app`: not known/);
  assert.equal((await main({ HASHES: "{", VT_API_KEY: "k" }, { ...io(), log: () => {} })).status, "error");
  assert.equal((await main({ VT_API_KEY: "k" }, { ...io(), log: () => {} })).status, "error");
});
