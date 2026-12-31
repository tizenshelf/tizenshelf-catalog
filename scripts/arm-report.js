// Writes what Ghidra read in the ARM files of an app (scripts/scan-arm.sh) for the reviewer:
//   OUT.arm.json   the files, and for each function that matters: what it calls, and with what
//   OUT.arm.c      the same functions as C; for an update, the new and changed ones first
//   OUT.arm.md     the calls alone, for the summary of the run
//   node scripts/arm-report.js OUT WORK NEW.json [OLD.json]     (the lists of arm-callers.js)
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { WATCHED } = require("./arm-callers.js");

const STRING = /("(?:[^"\\]|\\.)*")/;
// Ghidra puts a library, which has no address of its own, here.
const GHIDRA_BASE = 0x10000;

/**
 * A function's C without what moves when a library is built again: the names that Ghidra makes from
 * addresses, the running numbers that a compiler gives to static variables, and numbers that can be an
 * address. Those end on a multiple of four, inside the file. A port and most IP addresses are other
 * numbers, and texts are left as they are: a change of one stays a change.
 */
function withoutAddresses(c, end) {
  const isAddress = (text) => Number(text) % 4 === 0 && Number(text) < end + GHIDRA_BASE;
  const plain = (code) =>
    code
      .replace(/\b(FUN_|func_0x|DAT_|UNK_|PTR_\w*?|LAB_|SUB_|code_r0x|joined_r0x|\w*?Ram)[0-9a-f]{8}\b/g, "$1")
      .replace(/\b([A-Za-z_]\w*_)[0-9]{4,6}\b/g, "$1")
      .replace(/\b0x[0-9a-f]{5,8}\b/g, (text) => (isAddress(text) ? "address" : text));
  return c.split(STRING).map((part, i) => (i % 2 ? part : plain(part))).join("");
}

/** The calls of a function's C that matter, each with its arguments, on one line. */
function callsIn(c) {
  const calls = [];
  for (const { index } of c.matchAll(new RegExp(`\\b(?:${WATCHED.join("|")})\\(`, "g"))) {
    let depth = 0;
    for (const token of c.slice(index).matchAll(/"(?:[^"\\]|\\.)*"|[()]/g)) {
      if (token[0] === "(") depth++;
      if (token[0] === ")" && --depth === 0) {
        calls.push(c.slice(index, index + token.index + 1).replace(/\s+/g, " "));
        break;
      }
    }
  }
  return [...new Set(calls)];
}

/** The files of a list with what was read of them: { file, sha256, status, unseen, end, functions: [{ at, c }] }. */
function resultsOf(list, work) {
  const read = (name) => JSON.parse(fs.readFileSync(path.join(work, name), "utf8"));
  return read(list).map(({ file, sha256 }) => {
    const { status, unseen, end, callers } = read(`${sha256}.callers.json`);
    const found = { file, sha256, status, unseen, end, functions: [] };
    if (!callers.length) return found;
    // Ghidra writes nothing when it cannot read the file.
    if (!fs.existsSync(path.join(work, `${sha256}.c.json`))) return { ...found, status: "unread" };
    found.functions = read(`${sha256}.c.json`).map(({ at, c }) => ({ at: `0x${at.toString(16)}`, c }));
    return found;
  });
}

/** Marks each function of `files` that no file of `old` has with the same content. */
function compare(files, old) {
  const known = new Set(old.flatMap(({ functions, end }) => functions.map(({ c }) => c && withoutAddresses(c, end))));
  for (const { functions, end } of files) {
    for (const one of functions) one.isNew = one.c === null || !known.has(withoutAddresses(one.c, end));
  }
}

function markdown(files, isUpdate) {
  const lines = [];
  for (const { file, status, unseen, functions } of files) {
    // The names and texts are the app's own: four spaces keep them from being read as Markdown.
    lines.push("", `    ${JSON.stringify(file)}`, "");
    if (status !== "read") {
      lines.push(status === "other" ? "**Not read: it is for another processor.**" : "**Not read: a person must look at this file.**");
      continue;
    }
    const shown = functions.filter(({ isNew }) => isNew);
    const same = functions.length - shown.length;
    if (!functions.length) lines.push("Calls nothing that this scan looks for.");
    if (isUpdate && functions.length) lines.push(`${shown.length} new or changed, ${same} as in the listed version.`);
    if (unseen.length) lines.push("", `Also has ${unseen.join(", ")}, used through a pointer: the calls are not all below.`);
    lines.push("");
    for (const { at, c } of shown) {
      const calls = c === null ? ["not read"] : callsIn(c);
      lines.push(...calls.map((call) => `    ${at}  ${call.slice(0, 300)}`));
    }
  }
  return lines.join("\n") + "\n";
}

module.exports = { withoutAddresses, callsIn, compare, markdown };

if (require.main === module) {
  const [out, work, newList, oldList] = process.argv.slice(2);
  const files = resultsOf(newList, work);
  const isUpdate = Boolean(oldList);
  compare(files, isUpdate ? resultsOf(oldList, work) : []);
  const report = files.map(({ file, sha256, status, unseen, functions }) => ({
    file, sha256, status, unseen,
    functions: functions.map(({ at, isNew, c }) => ({ at, isNew, calls: c === null ? null : callsIn(c) })),
  }));
  fs.writeFileSync(`${out}.arm.json`, JSON.stringify({ isUpdate, files: report }, null, 2) + "\n");
  const inC = files.flatMap(({ file, functions }) => functions.map((one) => ({ file, ...one })));
  inC.sort((a, b) => Number(b.isNew) - Number(a.isNew));
  const heading = ({ file, at, isNew }) => `// ${JSON.stringify(file)} ${at}${isUpdate ? (isNew ? ", new or changed" : ", as in the listed version") : ""}\n`;
  fs.writeFileSync(`${out}.arm.c`, inC.map((one) => heading(one) + (one.c ?? "// not read\n")).join("\n"));
  fs.writeFileSync(`${out}.arm.md`, markdown(files, isUpdate));
}
