// Finds, in an ARM library or program, the functions that call what matters to a reviewer: that start
// a program, load a library, open a connection or make memory executable. It reads the file and runs
// nothing. The names come from the table that the TV's own loader uses, which no file can leave out;
// the list of sections, which can be missing, is only used for more function starts.
//   node scripts/arm-callers.js DIR WORK
// lists the ELF files of the folder DIR as JSON, and writes for each one, named by its SHA-256 hash, a
// copy WORK/HASH.elf and WORK/HASH.callers.json, which scripts/ArmCallers.java reads.
"use strict";
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const WATCHED = [
  "system", "popen", "execl", "execlp", "execle", "execv", "execvp", "execve", "posix_spawn", "posix_spawnp", "fork", "vfork",
  "dlopen", "connect", "bind", "mprotect", "memfd_create", "syscall", "ptrace",
];
const LOAD = 1, DYNAMIC = 2, UNWIND = 0x70000001, RELRO = 0x6474e552;
const EXECUTABLE = 1;

/** "arm", "other" (an ELF file for another processor) or null. */
function processorOf(bytes) {
  if (bytes.length < 52 || bytes.readUInt32BE(0) !== 0x7f454c46) return null;
  return bytes[4] === 1 && bytes[5] === 1 && bytes.readUInt16LE(18) === 40 ? "arm" : "other";
}

function segmentsOf(bytes) {
  const table = bytes.readUInt32LE(28);
  return Array.from({ length: bytes.readUInt16LE(44) }, (_, i) => {
    const [type, offset, address, , fileSize, size, flags] = words(bytes, table + 32 * i, 7);
    return { type, offset, address, fileSize, size, flags };
  });
}

function words(bytes, offset, count) {
  return Array.from({ length: count }, (_, i) => bytes.readUInt32LE(offset + 4 * i));
}

function textAt(bytes, offset) {
  return bytes.toString("latin1", offset, bytes.indexOf(0, offset));
}

/** The imported functions: the address of each slot that the loader fills, and the name. */
function importsOf(bytes, segments, offsetOf) {
  const dynamic = segments.find(({ type }) => type === DYNAMIC);
  if (!dynamic) return { slots: new Map(), pointers: new Set() };
  const tags = new Map();
  for (let at = dynamic.offset; at < dynamic.offset + dynamic.fileSize; at += 8) {
    const [tag, value] = words(bytes, at, 2);
    if (tag === 0) break;
    tags.set(tag, value);
  }
  const symbols = offsetOf(tags.get(6));
  const names = offsetOf(tags.get(5));
  const slots = new Map();
  const pointers = new Set();
  // The two tables of relocations, DT_REL and DT_JMPREL, each with the tag of its size.
  for (const [table, size] of [[17, 18], [23, 2]]) {
    if (!tags.has(table)) continue;
    const start = offsetOf(tags.get(table));
    for (let at = start; at < start + tags.get(size); at += 8) {
      const [slot, info] = words(bytes, at, 2);
      const kind = info & 0xff;
      // R_ARM_ABS32, R_ARM_GLOB_DAT and R_ARM_JUMP_SLOT.
      if (![2, 21, 22].includes(kind) || info >>> 8 === 0) continue;
      const name = textAt(bytes, names + bytes.readUInt32LE(symbols + 16 * (info >>> 8)));
      slots.set(slot, name);
      if (kind !== 22) pointers.add(name);
    }
  }
  return { slots, pointers };
}

/** An ARM instruction's constant: eight bits, turned right by twice the four bits above them. */
function constant(word) {
  const turn = 2 * ((word >>> 8) & 15);
  const value = word & 0xff;
  return turn ? ((value >>> turn) | (value << (32 - turn))) >>> 0 : value;
}

/** The short pieces of code through which a call leaves the file: "add ip, pc, ...; ldr pc, [ip, ...]". */
function stubsOf(bytes, code, slots) {
  const stubs = new Map();
  for (const { offset, address, fileSize } of code) {
    const word = (at) => (at < 0 ? 0 : bytes.readUInt32LE(offset + at));
    for (let at = 0; at + 4 <= fileSize; at += 4) {
      const jump = word(at);
      if (![0xe5bcf000, 0xe59cf000].includes((jump & 0xfffff000) >>> 0)) continue;
      let sum = jump & 0xfff;
      for (let from = at - 4; from >= at - 12; from -= 4) {
        const step = word(from);
        let start = from;
        if ((step & 0xfffff000) >>> 0 === 0xe28fc000) sum += address + from + 8 + constant(step);
        else if ((step & 0xfffff000) >>> 0 === 0xe28cc000) {
          sum += constant(step);
          continue;
        } else if (step === 0xe08cc00f && word(from - 4) === 0xe59fc004) {
          sum += address + from + 8 + word(at + 4);
          start = from - 4;
        } else break;
        const name = slots.get(sum >>> 0);
        if (name) stubs.set(address + start, name);
        break;
      }
    }
  }
  return stubs;
}

/** Where functions start: the table for stack unwinding, and the list of symbols when there is one. */
function startsOf(bytes, segments, isCode) {
  const starts = new Set();
  for (const { offset, address, fileSize } of segments.filter(({ type }) => type === UNWIND)) {
    for (let at = 0; at + 8 <= fileSize; at += 8) starts.add((address + at + ((bytes.readInt32LE(offset + at) << 1) >> 1)) >>> 0);
  }
  const sections = bytes.readUInt32LE(32);
  const count = sections ? bytes.readUInt16LE(48) : 0;
  for (let i = 0; i < count; i++) {
    const [, type, , , offset, size] = words(bytes, sections + 40 * i, 6);
    if (type !== 2 && type !== 11) continue;
    for (let at = offset; at + 16 <= offset + size; at += 16) {
      const isFunction = (bytes[at + 12] & 15) === 2 && bytes.readUInt16LE(at + 14) !== 0;
      if (isFunction) starts.add((bytes.readUInt32LE(at + 4) & ~1) >>> 0);
    }
  }
  return [...starts].filter(isCode).sort((a, b) => a - b);
}

/** Every branch in the code as [from, to, thumb], read both as ARM and as Thumb instructions. */
function* branchesOf(bytes, code) {
  for (const { offset, address, fileSize } of code) {
    for (let at = 0; at + 4 <= fileSize; at += 2) {
      if (at % 4 === 0) {
        const word = bytes.readUInt32LE(offset + at);
        if ((word & 0x0e000000) === 0x0a000000) {
          const half = word >>> 28 === 15 ? (word >>> 23) & 2 : 0;
          yield [address + at, address + at + 8 + ((word << 8) >> 6) + half, false];
        }
      }
      const high = bytes.readUInt16LE(offset + at);
      const low = bytes.readUInt16LE(offset + at + 2);
      const isCall = (low & 0xc000) === 0xc000;
      if ((high & 0xf800) !== 0xf000 || !(isCall || (low & 0xd000) === 0x9000)) continue;
      const sign = (high >>> 10) & 1;
      const bit1 = 1 ^ ((low >>> 13) & 1) ^ sign;
      const bit2 = 1 ^ ((low >>> 11) & 1) ^ sign;
      const far = -sign * 2 ** 24 + bit1 * 2 ** 23 + bit2 * 2 ** 22 + (high & 0x3ff) * 2 ** 12 + (low & 0x7ff) * 2;
      const toArm = (low & 0xd000) === 0xc000;
      yield [address + at, toArm ? ((address + at + 4) & ~3) + (far & ~3) : address + at + 4 + far, true];
    }
  }
}

/** The last of the sorted `starts` that is not after `address`. */
function startOf(starts, address) {
  let low = 0;
  let high = starts.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (starts[middle] <= address) low = middle + 1;
    else high = middle;
  }
  return starts[low - 1];
}

/**
 * @returns {{ lowest: number, end: number, readOnly: number[] | null, stubs: [number, string][],
 *   callers: { at: number, thumb: boolean, calls: string[] }[], unseen: string[] }}
 *   `unseen` names what the file imports but calls in a way that is not found here: through a pointer.
 */
function callersOf(bytes) {
  const segments = segmentsOf(bytes);
  const loaded = segments.filter(({ type }) => type === LOAD);
  const code = loaded.filter(({ flags }) => flags & EXECUTABLE);
  const inside = (list, address) => list.find((s) => address >= s.address && address < s.address + s.fileSize);
  const offsetOf = (address) => {
    const segment = inside(loaded, address);
    if (!segment) throw new Error("An address of the file points outside it");
    return segment.offset + address - segment.address;
  };
  const { slots, pointers } = importsOf(bytes, segments, offsetOf);
  const stubs = stubsOf(bytes, code, slots);
  const targets = new Map();
  for (const [at, name] of stubs) {
    if (!WATCHED.includes(name)) continue;
    targets.set(at, name);
    // Thumb code enters four bytes earlier, where "bx pc" changes to ARM.
    if (bytes.readUInt16LE(offsetOf(at) - 4) === 0x4778) targets.set(at - 4, name);
  }
  const starts = startsOf(bytes, segments, (address) => inside(code, address));
  const callers = new Map();
  const called = new Set();
  for (const [from, to, thumb] of branchesOf(bytes, code)) {
    const name = targets.get(to);
    const at = name && startOf(starts, from);
    if (at === undefined) continue;
    called.add(name);
    if (!callers.has(at)) callers.set(at, { at, thumb, calls: [] });
    const { calls } = callers.get(at);
    if (!calls.includes(name)) calls.push(name);
  }
  const relro = segments.find(({ type }) => type === RELRO);
  const imported = new Set([...slots.values()].filter((name) => WATCHED.includes(name)));
  return {
    lowest: Math.min(...loaded.map(({ address }) => address)),
    end: Math.max(...loaded.map(({ address, size }) => address + size)),
    readOnly: relro ? [relro.address, relro.address + relro.size] : null,
    stubs: [...stubs],
    callers: [...callers.values()].sort((a, b) => a.at - b.at),
    unseen: [...imported].filter((name) => pointers.has(name) || !called.has(name)).sort(),
  };
}

/** What is known of a file before Ghidra reads it; `status` is "read", "other" or "unread". */
function lookAt(bytes) {
  if (processorOf(bytes) === "other") return { status: "other", callers: [], unseen: [] };
  try {
    return { status: "read", ...callersOf(bytes) };
  } catch (error) {
    // A broken file, by accident or on purpose: the report names it.
    return { status: "unread", error: error.message, callers: [], unseen: [] };
  }
}

module.exports = { WATCHED, processorOf, callersOf, lookAt };

if (require.main === module) {
  const [dir, work] = process.argv.slice(2);
  const files = [];
  for (const entry of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const full = path.join(entry.parentPath, entry.name);
    const bytes = fs.readFileSync(full);
    if (!processorOf(bytes)) continue;
    const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
    files.push({ file: path.relative(dir, full), sha256 });
    fs.writeFileSync(path.join(work, `${sha256}.elf`), bytes);
    fs.writeFileSync(path.join(work, `${sha256}.callers.json`), JSON.stringify(lookAt(bytes)));
  }
  console.log(JSON.stringify(files.sort((a, b) => (a.file < b.file ? -1 : 1))));
}
