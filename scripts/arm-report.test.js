// Run with: node --test scripts/
"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { callsIn, compare, markdown } = require("./arm-report.js");

const file = (...codes) => ({
  file: "lib/libapp.so", status: "read", unseen: [], end: 0x2000000, functions: codes.map((c, i) => ({ at: `0x${i}`, c })),
});

test("a function that only moved is the same; another port, text or host is a change", () => {
  const old = file('void FUN_0010a000(void) { uRam00354530 = seen_2849; f(0x354530); connect(x, 0x901f0002, "a_1000", 0x100007f); }');
  const now = file(
    'void FUN_0010b004(void) { uRam00364534 = seen_2901; f(0x364534); connect(x, 0x901f0002, "a_1000", 0x100007f); }',
    'void FUN_0010b004(void) { uRam00364534 = seen_2901; f(0x364534); connect(x, 0xf5650002, "a_1000", 0x100007f); }',
    'void FUN_0010b004(void) { uRam00364534 = seen_2901; f(0x364534); connect(x, 0x901f0002, "a_1001", 0x100007f); }',
    'void FUN_0010b004(void) { uRam00364534 = seen_2901; f(0x364534); connect(x, 0x901f0002, "a_1000", 0x101007f); }',
    null,
  );
  compare([now], [old]);
  assert.deepEqual(now.functions.map(({ isNew }) => isNew), [false, true, true, true, true]);
});

test("a call is shown whole, with brackets in its texts and over several lines", () => {
  assert.deepEqual(callsIn('x = popen("ls (a\\") | sh"\n          ,"r");\n  if (dlopen(f(1),2) == 0) my_system(1);'), [
    'popen("ls (a\\") | sh" ,"r")',
    "dlopen(f(1),2)",
  ]);
});

test("the summary names a file that was not read, and shows a file's own words only as code", () => {
  const app = file('system("**x** <img>");');
  const broken = { ...file(), file: "a\n# b.so", status: "unread" };
  compare([app, broken], []);
  const text = markdown([app, broken], false);
  assert.match(text, /^ {4}0x0 {2}system\("\*\*x\*\* <img>"\)$/m);
  assert.match(text, /^ {4}"a\\n# b\.so"\n\n\*\*Not read: a person must look at this file\.\*\*$/m);
});
