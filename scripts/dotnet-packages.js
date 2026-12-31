// The .NET packages that a native app says it is built with (its *.deps.json files) and the known
// holes in them, from OSV-Scanner's JSON:
//   node scripts/dotnet-packages.js OSV.json DIR
// prints {"read", "vulnerable": [{"name", "version", "ids", "severity", "fixed", "inPackage"}]}.
// severity is the highest CVSS score or null, fixed the first version without the hole or null.
// inPackage is false when the app names the package but carries none of its files.
"use strict";
const fs = require("node:fs");
const path = require("node:path");

/** "name/version" of each package in the folder's *.deps.json files, with the names of its .dll files. */
function packagesOf(dir) {
  const packages = new Map();
  for (const file of fs.readdirSync(dir, { recursive: true }).filter((name) => name.endsWith(".deps.json"))) {
    const deps = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8").replace(/^\uFEFF/, ""));
    for (const [key, library] of Object.entries(deps.libraries ?? {})) {
      if (library.type === "package" && !packages.has(key)) packages.set(key, new Set());
    }
    for (const target of Object.values(deps.targets ?? {})) {
      for (const [key, { runtime }] of Object.entries(target)) {
        for (const name of Object.keys(runtime ?? {})) packages.get(key)?.add(path.posix.basename(name));
      }
    }
  }
  return packages;
}

function report(osv, dir) {
  const packages = packagesOf(dir);
  const present = new Set(fs.readdirSync(dir, { recursive: true }).map((name) => path.basename(name)));
  const vulnerable = new Map();
  for (const result of osv.results ?? []) {
    if (!result.source.path.endsWith(".deps.json")) continue;
    for (const { package: { name, version }, groups, vulnerabilities } of result.packages) {
      const fixed = vulnerabilities.flatMap(({ affected = [] }) =>
        affected
          .filter((one) => one.package?.name === name)
          .flatMap(({ ranges = [] }) => ranges.flatMap(({ events }) => events.flatMap((event) => event.fixed ?? [])))
      );
      vulnerable.set(`${name}/${version}`, {
        name,
        version,
        ids: groups.flatMap(({ ids }) => ids),
        severity: Math.max(...groups.map(({ max_severity: score }) => Number(score) || 0)) || null,
        fixed: fixed.length === 1 ? fixed[0] : null,
        inPackage: [...(packages.get(`${name}/${version}`) ?? [])].some((file) => present.has(file))
      });
    }
  }
  return { read: packages.size, vulnerable: [...vulnerable.values()] };
}

module.exports = { report };
if (require.main === module) {
  const [osv, dir] = process.argv.slice(2);
  console.log(JSON.stringify(report(JSON.parse(fs.readFileSync(osv, "utf8")), dir)));
}
