#!/usr/bin/env bash
# Reads the ARM code of an unpacked native app without running it: only the functions that start
# programs, load libraries, open connections or make memory executable (scripts/arm-callers.js), each
# written back as C by Ghidra in the jail (jail.sh) with no network. Writes OUT.arm.json, OUT.arm.c and
# OUT.arm.md (scripts/arm-report.js). A file that cannot be read is named as not read; Ghidra not
# working at all is an error.
#   bash scripts/scan-arm.sh OUT NEW [OLD]      (folders of the unpacked versions)
# Needs JAVA_HOME, a JDK 21 or later. After a change run scripts/test-scan-arm.sh.
set -euo pipefail
GHIDRA=ghidra_12.2_PUBLIC
GHIDRA_ZIP=Ghidra_12.2_build/${GHIDRA}_20261016.zip
GHIDRA_SHA256=2c2cd776db3c1f6a097ba418922378ac3649cadd5e844a6f5f088ae628a7be67
# The longest that one file may take, in seconds. One of 49 MB took 80.
LIMIT=1800
: "${RUNNER_TEMP:?}" "${JAVA_HOME:?}"
out=${1:?the start of the names of the results}
new=${2:?the unpacked package}
old=${3:-}
here=$(cd "$(dirname "$0")" && pwd)
tools="$RUNNER_TEMP/ghidra"
work=$(mktemp -d "$RUNNER_TEMP/scan-arm-XXXXXX")
trap 'rm -rf "$work"' EXIT

node "$here/arm-callers.js" "$new" "$work" > "$work/new.json"
if [ -n "$old" ]; then node "$here/arm-callers.js" "$old" "$work" > "$work/old.json"; fi

install_ghidra() {
  [ ! -d "$tools" ] || return 0
  bash "$here/retry.sh" curl -sSfL -o "$RUNNER_TEMP/ghidra.zip" \
    "https://github.com/NationalSecurityAgency/ghidra/releases/download/$GHIDRA_ZIP"
  echo "$GHIDRA_SHA256  $RUNNER_TEMP/ghidra.zip" | sha256sum -c - >&2
  unzip -q "$RUNNER_TEMP/ghidra.zip" -d "$tools.new"
  rm "$RUNNER_TEMP/ghidra.zip"
  mv "$tools.new" "$tools"
}

# Writes the functions of $1.callers.json in the file $1.elf to $1.c.json. The jail lets nothing out
# but its output, so Ghidra's project and log stay in the jail's own /tmp.
read_file() {
  # shellcheck disable=SC2016 # for the shell in the jail
  bash "$here/jail.sh" "$LIMIT" unshare --net --map-current-user \
    env JAVA_HOME="$JAVA_HOME" PATH="$JAVA_HOME/bin:$PATH" XDG_CACHE_HOME=/tmp/cache GHIDRA_HEADLESS_MAXMEM=6G \
    sh -c '
      project=$(mktemp -d)
      "$1/support/analyzeHeadless" "$project" app -import "$2.elf" -processor ARM:LE:32:v8 -noanalysis -deleteProject \
        -scriptPath "$3" -postScript ArmCallers.java "$2.callers.json" "$project/c.json" > "$project/log" 2>&1
      cat "$project/c.json" || { tail -n 40 "$project/log" >&2; exit 1; }
    ' sh "$tools/$GHIDRA" "$1" "$here" > "$1.c.json" || rm -f "$1.c.json"
}

wanted=0
for callers in "$work"/*.callers.json; do
  [ -e "$callers" ] || continue
  jq -e '.callers | length > 0' "$callers" > /dev/null || continue
  wanted=$((wanted + 1))
  install_ghidra
  read_file "${callers%.callers.json}"
done
if [ "$wanted" -gt 0 ] && ! compgen -G "$work/*.c.json" > /dev/null; then
  echo "Ghidra read none of the $wanted files" >&2
  exit 1
fi
node "$here/arm-report.js" "$out" "$work" new.json ${old:+old.json}
