#!/usr/bin/env bash
# Every file under yara/tests/hit must match some rule, every file under
# yara/tests/miss must match none. Needs the yara-x command (yr) on the PATH.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
fail=0
matches() { # one file: prints the names of the rules that match it
  for rules in yara/*.yar; do
    yr scan "$rules" "$1" || { echo "yr failed on $rules" >&2; return 2; }
  done
}
for file in yara/tests/hit/*; do
  if [ -z "$(matches "$file")" ]; then echo "no rule matches $file" >&2; fail=1; fi
done
for file in yara/tests/miss/*; do
  hits=$(matches "$file")
  if [ -n "$hits" ]; then echo "unexpected match in $file: $hits" >&2; fail=1; fi
done
[ "$fail" -eq 0 ] && echo "yara rules: hits and misses as expected"
exit "$fail"
