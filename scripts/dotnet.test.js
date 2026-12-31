// What the review reads about a native app's .NET code. Run with: node --test scripts/
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { capabilities } = require("./dotnet-report.js");
const { report } = require("./dotnet-packages.js");

const rule = (namespace, more = {}) => ({ meta: { namespace, lib: false, ...more }, matches: [] });
const call = (api, success) => ({ success, node: { type: "feature", feature: { type: "api", api } }, children: [] });
const either = (...children) => [[{}, { success: true, node: { type: "statement" }, children }]];

test("capa's names become sentences, and what only says .NET is left out", () => {
  assert.deepEqual(
    capabilities({
      rules: {
        "compiled to the .NET platform": rule("runtime/dotnet"),
        "contain loop": rule(undefined, { lib: true }),
        "send HTTP request": rule("communication/http/client"),
        "create TCP socket": rule("communication/socket/tcp"),
        "start TCP server": rule("communication/tcp/serve"),
        "create process in .NET": rule("host-interaction/process/create"),
        "read file in .NET": rule("host-interaction/file-system/read"),
        "invoke .NET assembly method": rule("load-code/dotnet"),
        "reference analysis tools strings": rule("anti-analysis")
      }
    }),
    {
      does: [
        { words: "Starts other programs.", capa: ["create process in .NET"] },
        { words: "Waits for connections: it is a server on the TV.", capa: ["start TCP server"] },
        { words: "Talks to other devices or servers over the network.", capa: ["create TCP socket", "send HTTP request"] }
      ],
      other: ["invoke .NET assembly method", "read file in .NET", "reference analysis tools strings"]
    }
  );
});

test("an app that ends itself does not end other programs", () => {
  const does = (...calls) =>
    capabilities({ rules: { "terminate process": { ...rule("host-interaction/process/terminate"), matches: either(...calls) } } }).does;
  const kill = "System.Diagnostics.Process::Kill";
  assert.deepEqual(does(call(kill, false), call("System.Environment::Exit", true)), []);
  assert.deepEqual(does(call(kill, true)), [{ words: "Ends other programs.", capa: ["terminate process"] }]);
});

test("a known hole says whether the app carries the package that has it", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "packages-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const names = ["Own.Json", "Tv.Http"];
  const deps = {
    targets: { net: Object.fromEntries(names.map((name) => [`${name}/1.0.0`, { runtime: { [`lib/net/${name}.dll`]: {} } }])) },
    libraries: { ...Object.fromEntries(names.map((name) => [`${name}/1.0.0`, { type: "package" }])), "App/1.0.0": { type: "project" } }
  };
  fs.writeFileSync(path.join(dir, "App.deps.json"), "\uFEFF" + JSON.stringify(deps));
  fs.mkdirSync(path.join(dir, "bin"));
  fs.writeFileSync(path.join(dir, "bin/Own.Json.dll"), "");
  const found = names.map((name) => ({
    package: { name, version: "1.0.0", ecosystem: "NuGet" },
    groups: [{ ids: [`GHSA-${name}`], max_severity: "7.5" }],
    vulnerabilities: [{ id: `GHSA-${name}`, affected: [{ package: { name }, ranges: [{ events: [{ introduced: "0" }, { fixed: "1.0.1" }] }] }] }]
  }));
  const hole = (name, inPackage) => ({ name, version: "1.0.0", ids: [`GHSA-${name}`], severity: 7.5, fixed: "1.0.1", inPackage });
  assert.deepEqual(report({ results: [{ source: { path: "/scan/App.deps.json" }, packages: found }] }, dir), {
    read: 2,
    vulnerable: [hole("Own.Json", true), hole("Tv.Http", false)]
  });
});
