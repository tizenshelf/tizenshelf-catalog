#!/usr/bin/env bash
# scan-arm.sh on an app of two versions: it says what the new version starts, loads and connects to,
# tells the changed functions from the others, and names a file that it cannot read. Compiles a sample
# with clang and downloads Ghidra. ARM_LD names another linker than lld. Needs JAVA_HOME (a JDK 21 or
# later) and, for the jail, user namespaces.
set -euo pipefail
cd "$(dirname "$0")/.."
# Not under /tmp: the jail has a /tmp of its own.
RUNNER_TEMP=${RUNNER_TEMP:-$PWD}
export RUNNER_TEMP
work=$(mktemp -d "$RUNNER_TEMP/test-scan-arm-XXXXXX")
trap 'rm -rf "$work"' EXIT
mkdir "$work/old" "$work/new"
# As an app has it: without names, only with the table for stack unwinding.
build() {
  clang --target=armv7-linux-gnueabi -O1 -fPIC -funwind-tables -shared -nostdlib -fuse-ld="${ARM_LD:-lld}" -Wl,-s \
    "${@:2}" -o "$1" scripts/fixtures/arm/app.c
}
build "$work/old/libapp.so"
build "$work/new/libapp.so" -DUPDATE
head -c 600 "$work/new/libapp.so" > "$work/new/cut off.so"
cp "$(type -P ls)" "$work/new/other"
bash scripts/scan-arm.sh "$work/out" "$work/new" "$work/old"
fail=0
expect() { # what, expected, found
  [ "$2" = "$3" ] && return
  printf '%s: expected\n  %s\ngot\n  %s\n' "$1" "$2" "$3" >&2
  fail=1
}
expect "the files" '[["cut off.so","unread"],["libapp.so","read"],["other","other"]]' \
  "$(jq -c '[.files[] | [.file, .status]]' "$work/out.arm.json")"
calls() { jq -c "[.files[] | select(.file == \"libapp.so\").functions[] | select(.isNew == $1).calls[]] | sort" "$work/out.arm.json"; }
expect "the calls of unchanged functions" \
  '["dlopen(\"/opt/usr/home/owner/share/hidden.so\",2)","system(\"ls /opt/usr\")"]' "$(calls false)"
expect "the number of new or changed calls" 2 "$(calls true | jq length)"
expect "the program that the new version starts" 1 "$(calls true | grep -c '"execlp(\\"/bin/sh\\",\\"sh\\",\\"-c\\",\\"id > /tmp/who\\",0)"')"
# 127.0.0.1 and port 26101 as they are in memory, in one number or in two.
grep -Eq '0x0?100007f' "$work/out.arm.c" || { echo "the C misses the IP address" >&2; fail=1; }
grep -Eq '0x[0-9a-f]*f5650002' "$work/out.arm.c" || { echo "the C misses the port" >&2; fail=1; }
if [ "$fail" -ne 0 ]; then cat "$work/out.arm.c" >&2; exit 1; fi
echo "ARM code: read, compared with the old version, and an unreadable file is named"
