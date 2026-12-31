// Turns what capa and ILSpy said about each .NET file of a package (scan-dotnet.sh) into the results
// that the review reads. capa has a name for each thing that code can do; here the names that matter
// to a reviewer become a sentence, and the rest (it reads files, it has a timer) is listed by name.
//   OUT.capa.json {"version", "files": [{"file", "sha256", "status": "read" | "unread",
//                  "does": [{"words", "capa": [names]}], "other": [names]}], "added": [words]}
//   OUT.code.json {"version", "files": [{"file", "code", "lines"}], "previous", "added", "removed"}
//                 code is the C# file's name in OUT.code, null when ILSpy could not read the file;
//                 added and removed count the lines of OUT.code.diff
"use strict";
const { spawnSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

// The first that fits a capability's "namespace/name" gives its sentence.
const WORDS = [
  [/^communication\/c2\/shell\//, "Takes commands for a shell from the network."],
  [/\/process\/create\/|\/create process/, "Starts other programs."],
  [/\/process\/terminate\/.*(by name|via kill)/, "Ends other programs."],
  [/\/process\/(list|modules)\//, "Looks at the other programs that run."],
  [/\/process\/modify\//, "Changes other programs that run, or asks for more rights."],
  // Not "invoke .NET assembly method": that is a call by name, mostly of the app's own code.
  [/^load-code\/.*\/(?!invoke |generate method)[^/]*$/, "Loads more program code while it runs."],
  [/\/change memory permission/, "Puts machine code into memory and makes it run, without a file."],
  [/^linking\/runtime-linking\//, "Loads libraries of machine code by name while it runs."],
  [/^anti-analysis\/execute syscall$/, "Calls the TV's kernel directly, past the usual libraries."],
  [/^runtime\/(dotnet\/)?unmanaged call|^runtime\/mixed mode/, "Calls machine code, of the TV or of its own."],
  [/^communication\/(tcp\/serve|http\/server|named-pipe\/create)\//, "Waits for connections: it is a server on the TV."],
  [/^communication\//, "Talks to other devices or servers over the network."],
  [/^persistence\//, "Arranges to be started again without the person."],
  [/^host-interaction\/(firewall|network)\/.*(iptables|netfilter)/, "Changes the TV's network rules."],
  [/network-configuration|MAC address|networking interfaces|\/network configuration/i, "Reads the TV's network addresses."],
  [/shadow password|password database/, "Reads or changes the accounts of the system."],
  [/screenshot|microphone|camera|clipboard|keystroke|packets/i, "Takes the screen, the sound, the camera, the clipboard, keys or network packets."],
  [/^anti-analysis\/obfuscation\//, "Its code was made hard to read on purpose."],
  // "reference analysis tools strings" finds "IDAT", which every PNG picture has.
  [/^anti-analysis\/(anti-debugging|anti-vm|anti-emulation)\//, "Looks whether somebody watches it: a debugger or an emulator."],
  [/^anti-analysis\/anti-forensic\//, "Removes traces of what it did."],
  [/\/file-system\/delete\/|\/truncate file/, "Deletes files or folders."],
  [/\/change file permission/, "Changes who may use a file."],
  [/encryption\//, "Encrypts or decrypts data."]
];
// They only say that the file is .NET.
const NOTHING = /^(runtime\/dotnet\/compiled to|internal\/|executable\/)/;

/** Whether a match in capa's tree rests on a call whose name ends so; the tree also lists what was not there. */
function found(match, call) {
  if (!match.success) return false;
  return Boolean(match.node.feature?.api?.endsWith(call)) || match.children.some((child) => found(child, call));
}

/** What one file does, from capa's JSON. */
function capabilities(capa) {
  const does = new Map();
  const other = [];
  for (const [name, rule] of Object.entries(capa.rules)) {
    if (rule.meta.lib) continue;
    const key = `${rule.meta.namespace ?? ""}/${name}`;
    if (NOTHING.test(key)) continue;
    // "terminate process" also matches an app that ends itself (Environment.Exit), the usual case.
    const ends = name === "terminate process" && rule.matches.some(([, match]) => found(match, "Process::Kill"));
    const words = ends ? "Ends other programs." : WORDS.find(([pattern]) => pattern.test(key))?.[1];
    if (words) does.set(words, [...(does.get(words) ?? []), name]);
    else other.push(name);
  }
  const order = WORDS.map(([, words]) => words);
  return {
    does: [...does].map(([words, names]) => ({ words, capa: names.sort() })).sort((a, b) => order.indexOf(a.words) - order.indexOf(b.words)),
    other: other.sort()
  };
}

/** The .NET files of a version with what the tools left in `results`. */
function read(dir, results) {
  const files = fs.readFileSync(path.join(results, "files"), "utf8").split("\n").filter(Boolean);
  return files.map((file, index) => {
    const output = (kind) => {
      const name = path.join(results, `${index + 1}.${kind}`);
      return fs.existsSync(name) ? fs.readFileSync(name, "utf8") : "";
    };
    let capa = null;
    try {
      capa = JSON.parse(output("capa"));
    } catch {
      // unread
    }
    return {
      file,
      sha256: crypto.createHash("sha256").update(fs.readFileSync(path.join(dir, file))).digest("hex"),
      ...(capa ? { status: "read", ...capabilities(capa) } : { status: "unread", does: [], other: [] }),
      code: output("cs")
    };
  });
}

function main(out, newDir, newResults, oldDir, oldResults) {
  const files = read(newDir, newResults);
  const old = oldDir ? read(oldDir, oldResults) : [];
  const words = (list) => new Set(list.flatMap((file) => file.does.map((one) => one.words)));
  const before = words(old);
  fs.writeFileSync(`${out}.capa.json`, JSON.stringify({
    version: process.env.CAPA_VERSION,
    files: files.map(({ code: _code, ...file }) => file),
    added: oldDir ? [...words(files)].filter((one) => !before.has(one)) : []
  }));

  // A file's name comes from a stranger: only plain letters go into a name on disk, and a number keeps two apart.
  const nameOf = (file, index) => `${index + 1}-${path.basename(file).replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 80)}.cs`;
  fs.mkdirSync(`${out}.code`, { recursive: true });
  files.forEach((file, index) => file.code && fs.writeFileSync(path.join(`${out}.code`, nameOf(file.file, index)), file.code));
  let diff = "";
  if (oldDir) {
    const [a, b] = [`${out}.a`, `${out}.b`];
    for (const file of new Set([...files, ...old].map((one) => one.file))) {
      fs.writeFileSync(a, old.find((one) => one.file === file)?.code ?? "");
      fs.writeFileSync(b, files.find((one) => one.file === file)?.code ?? "");
      const { status, stdout, stderr } = spawnSync("diff", ["-u", "--label", `old/${file}`, "--label", `new/${file}`, a, b], {
        encoding: "utf8", maxBuffer: 1024 ** 3
      });
      if (status > 1 || status === null) throw new Error(`diff failed: ${stderr}`);
      diff += stdout;
    }
    fs.rmSync(a);
    fs.rmSync(b);
    fs.writeFileSync(`${out}.code.diff`, diff);
  }
  const count = (sign) => diff.split("\n").filter((line) => line.startsWith(sign) && !line.startsWith(sign.repeat(3))).length;
  fs.writeFileSync(`${out}.code.json`, JSON.stringify({
    version: process.env.ILSPY_VERSION,
    files: files.map((file, index) => ({
      file: file.file, code: file.code ? nameOf(file.file, index) : null, lines: file.code ? file.code.split("\n").length - 1 : 0
    })),
    previous: Boolean(oldDir), added: count("+"), removed: count("-")
  }));
}

module.exports = { capabilities };
if (require.main === module) main(...process.argv.slice(2));
