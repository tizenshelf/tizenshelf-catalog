// Run with: node --test scripts/
"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const crypto = require("node:crypto");
const { lookupAll, parse, summarize, main } = require("./virustotal.js");

const HASH = "a".repeat(64);
const stats = (malicious, suspicious = 0) => ({ malicious, suspicious, undetected: 60, harmless: 0, timeout: 1 });
const reply = (status, body) => ({ status, json: async () => (body instanceof Error ? Promise.reject(body) : body) });
const io = (...replies) => {
  const calls = [];
  let time = 0;
  return {
    calls,
    apiKey: "k",
    now: () => time,
    sleep: async (ms) => {
      time += ms;
      calls.push("sleep");
    },
    fetch: async (url, init) => {
      calls.push({ url, key: init.headers && init.headers["x-apikey"] });
      const next = replies.shift();
      if (next instanceof Error) throw next;
      return next;
    }
  };
};

// The answer about one package with this hash, without its id and hash.
const lookup = async (hash, fake) => {
  const { id: _id, hash: _hash, ...rest } = (await lookupAll({ app: hash }, fake)).results[0];
  return rest;
};
// The same with a public address, so an unknown package is uploaded.
const submit = async (hash, url, fake) => {
  const { id: _id, hash: _hash, ...rest } = (await lookupAll({ app: hash }, fake, { app: url })).results[0];
  return rest;
};
const UNKNOWN = { status: "unknown", reason: "not-fetched" };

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
  assert.deepEqual(await lookup(HASH, io(reply(404))), UNKNOWN);
  assert.deepEqual(await lookup(HASH, io(reply(401))), { status: "error" });
  const offline = new Error("offline");
  assert.deepEqual(await lookup(HASH, io(offline, offline, offline)), { status: "error" });
  assert.deepEqual(await lookup(HASH, io(reply(200, new Error("not json")))), { status: "error" });
  // Missing or odd counts read as zero, and without one engine's answer there is no analysis.
  assert.deepEqual(await lookup(HASH, io(reply(200, { data: { attributes: { last_analysis_stats: { malicious: "9" } } } }))), {
    status: "unknown",
    reason: "not-fetched"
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
  const fake = io(listed, file(), queued, ...Array.from({ length: 40 }, () => analysis("completed", none)));
  assert.equal((await lookupAll({ app: PACKAGE_HASH }, fake, { app: URL })).status, "unknown");
});

test("an uploaded package that an engine flags is a detection", async () => {
  const fake = io(reply(404), file(), queued, analysis("completed", { ...clean, malicious: 1 }));
  assert.equal((await submit(PACKAGE_HASH, URL, fake)).status, "detected");
});

test("an analysis that does not finish in 30 minutes stays not known", async () => {
  const fake = io(reply(404), file(), queued, ...Array.from({ length: 40 }, () => analysis("in-progress")));
  const result = await submit(PACKAGE_HASH, URL, fake);
  assert.deepEqual(result, { status: "unknown", uploaded: true, reason: "not-finished" });
  assert.equal(fake.calls.filter((c) => c === "sleep").length, 31);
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
    const fake = io(reply(404), ...answers);
    assert.deepEqual(await submit(PACKAGE_HASH, url, fake), UNKNOWN);
    assert.equal(fake.calls.filter((c) => c.url && c.url.startsWith("https://www.virustotal.com/")).length, 1);
  }
  // An analysis of another file, or a refused upload, is an error.
  assert.equal((await submit(PACKAGE_HASH, URL, io(reply(404), file(), reply(400)))).status, "error");
  const other = reply(200, { data: { attributes: { status: "completed", stats: clean } }, meta: { file_info: { sha256: HASH } } });
  assert.equal((await submit(PACKAGE_HASH, URL, io(reply(404), file(), queued, other))).status, "error");
});

// A stored (not packed) ZIP archive of these files.
function zip(files) {
  const parts = [];
  const list = [];
  let at = 0;
  for (const [name, bytes] of Object.entries(files)) {
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt32LE(bytes.length, 20);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(at, 42);
    parts.push(local, Buffer.from(name), bytes);
    list.push(central, Buffer.from(name));
    at += 30 + name.length + bytes.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, ...list, end]);
}

/**
 * A stand-in for VirusTotal and for the package's public address. It knows the files in `known`
 * (hash to counts), takes every upload and has its analysis ready at once.
 */
function server(bytes, known = {}) {
  const fake = { ...io(), requests: [], uploads: [] };
  fake.fetch = async (url, init) => {
    if (url === URL) return file(bytes);
    fake.requests.push(fake.now());
    assert.equal(init.headers["x-apikey"], "k");
    if (init.method === "POST") {
      const sent = Buffer.from(await init.body.get("file").arrayBuffer());
      fake.uploads.push({ url, hash: sha(sent) });
      return reply(200, { data: { id: sha(sent) } });
    }
    if (url.endsWith("/files/upload_url")) return reply(200, { data: `https://www.virustotal.com/_ah/upload/${fake.requests.length}` });
    const hash = url.split("/").at(-1);
    if (url.includes("/analyses/")) {
      return reply(200, { data: { attributes: { status: "completed", stats: clean } }, meta: { file_info: { sha256: hash } } });
    }
    return known[hash] ? reply(200, { data: { attributes: { last_analysis_stats: known[hash] } } }) : reply(404);
  };
  return fake;
}
const sha = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");
const DLL = Buffer.from("MZ a program");
const SO = Buffer.from("\x7fELF a library", "latin1");

test("a native app is asked about file by file, by hash first, and only what is unknown goes up", async () => {
  const bytes = zip({ "bin/App.dll": DLL, "lib/liba.so": SO, "res/same.so": SO, "res/a.png": Buffer.from("a picture") });
  const fake = server(bytes, { [sha(bytes)]: clean, [sha(DLL)]: { ...clean, malicious: 2 } });
  const result = await lookupAll({ app: sha(bytes) }, fake, { app: URL }, ["app"]);
  assert.equal(result.status, "detected");
  assert.equal(result.results[0].status, "clean");
  assert.deepEqual(
    result.results[0].files.map((inside) => [inside.name, inside.status, inside.uploaded]),
    [["bin/App.dll", "detected", undefined], ["lib/liba.so", "clean", true]]
  );
  assert.deepEqual(fake.uploads, [{ url: "https://www.virustotal.com/api/v3/files", hash: sha(SO) }]);
  const text = summarize(parse(JSON.stringify(result)));
  assert.match(text, /^- `app`: no detection: 0 malicious/m);
  assert.match(text, /^ {2}- Programs and libraries inside: 2, no detection in 1\.$/m);
  assert.match(text, /^ {2}- `bin\/App\.dll`: \*\*detected\*\*: 2 malicious/m);
});

test("no more than four requests go out in a minute", async () => {
  const bytes = zip(Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`${i}.dll`, Buffer.from(`MZ${i}`)])));
  const fake = server(bytes);
  assert.equal((await lookupAll({ app: sha(bytes) }, fake, { app: URL }, ["app"])).status, "clean");
  assert.equal(fake.requests.length, 30); // ten files: a question, an upload and an answer for each
  for (const [i, time] of fake.requests.entries()) if (i >= 4) assert.ok(time - fake.requests[i - 4] >= 60000, `request ${i}`);
});

test("a package over 32 MB goes up through an address of its own", async () => {
  const bytes = Buffer.alloc(33 * 1024 * 1024);
  const fake = server(bytes);
  const result = await lookupAll({ app: sha(bytes) }, fake, { app: URL });
  assert.equal(result.status, "clean");
  assert.deepEqual(fake.uploads, [{ url: "https://www.virustotal.com/_ah/upload/2", hash: sha(bytes) }]);
});

test("the key never goes to an address that is not VirusTotal's", async () => {
  const bytes = Buffer.alloc(33 * 1024 * 1024);
  const fake = io(reply(404), file(bytes), reply(200, { data: "https://example.com/www.virustotal.com/" }));
  assert.equal((await lookupAll({ app: sha(bytes) }, fake, { app: URL })).status, "error");
  assert.deepEqual(
    fake.calls.map((c) => c.url),
    [`https://www.virustotal.com/api/v3/files/${sha(bytes)}`, URL, "https://www.virustotal.com/api/v3/files/upload_url"]
  );
});

test("a file too large for VirusTotal is said to be so, never clean", async () => {
  const fake = { ...server(PACKAGE), maxUpload: 4 };
  const result = await lookupAll({ app: PACKAGE_HASH }, fake, { app: URL });
  assert.equal(result.status, "unknown");
  assert.match(summarize(parse(JSON.stringify(result))), /`app`: too large for VirusTotal/);
});

test("a native app whose files cannot be read, or are too many, is never clean", async () => {
  const known = { [PACKAGE_HASH]: clean };
  const broken = await lookupAll({ app: PACKAGE_HASH }, server(PACKAGE, known), { app: URL }, ["app"]);
  assert.equal(broken.status, "error");
  assert.match(summarize(broken), /`the files in the package`: the lookup failed/);
  const dlls = Array.from({ length: 41 }, (_, i) => Buffer.from(`MZ${i}`));
  const bytes = zip(Object.fromEntries(dlls.map((dll, i) => [`${i}.dll`, dll])));
  const all = Object.fromEntries([bytes, ...dlls].map((one) => [sha(one), clean]));
  const many = await lookupAll({ app: sha(bytes) }, server(bytes, all), { app: URL }, ["app"]);
  assert.equal(many.status, "unknown");
  assert.match(summarize(parse(JSON.stringify(many))), /too many files/);
});

test("a stranger's file name cannot write on the card", () => {
  const files = [{ name: "a`\n# <b>", hash: HASH, status: "unknown", reason: "<b>" }];
  const text = summarize(parse(JSON.stringify({ status: "unknown", results: [{ id: "app", hash: HASH, status: "clean", stats: clean, files }] })));
  assert.match(text, /^ {2}- `a\?\?\? \?b\?`: not known to VirusTotal, and not uploaded\.$/m);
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
