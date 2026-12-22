// Fails when an entry still lists a revoked version. publish refuses such a catalog, so the change
// that revokes a version must also move its entry or remove it. check.yml runs it on every pull request.
// The rule and the reader of revocations.json are the tools' own (packages/core), so both agree.
// Usage: node scripts/revoked.js TIZENSHELF_CHECKOUT (built)
"use strict";

const fs = require("node:fs");
const path = require("node:path");

/** One line for each entry whose listed version `isRevoked`. */
function listedRevoked(entries, list, isRevoked) {
  return entries.flatMap((entry) => {
    const version = entry.source.type === "npm" ? entry.source.version : entry.source.tag;
    if (!isRevoked(entry, version, list)) return [];
    return `apps/${entry.id}.json lists ${version}, which is revoked. In this same pull request, move the entry to another version or remove its file.`;
  });
}

module.exports = { listedRevoked };

if (require.main === module) {
  const { isRevoked, readRevocations, validateEntry } = require(path.resolve(process.argv[2], "packages/core"));
  const root = path.join(__dirname, "..");
  const entries = fs.readdirSync(path.join(root, "apps")).filter((name) => name.endsWith(".json"))
    .map((name) => validateEntry(JSON.parse(fs.readFileSync(path.join(root, "apps", name), "utf8"))));
  const lines = listedRevoked(entries, readRevocations(fs.readFileSync(path.join(root, "revocations.json"))), isRevoked);
  for (const line of lines) console.log(`::error::${line}`);
  process.exitCode = lines.length ? 1 : 0;
}
