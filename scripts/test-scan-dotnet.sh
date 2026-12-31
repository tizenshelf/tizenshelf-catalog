#!/usr/bin/env bash
# scan-dotnet.sh on an app of two versions: it says what the new version can do that the old one could
# not, gives the reviewer the code and the difference, and names a file that it cannot read. Compiles
# two samples and downloads capa and ILSpy. Needs the .NET SDK and, for the jail, user namespaces.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
# Not under /tmp: the jail has a /tmp of its own.
work=$(mktemp -d "${RUNNER_TEMP:-$PWD}/scan-dotnet-XXXXXX")
trap 'rm -rf "$work"' EXIT
bash scripts/build-samples.sh "$work/samples" yara/tests/native/{plain,native_starts_programs}.cs || exit 1
mkdir "$work/old" "$work/new"
cp "$work/samples/plain.dll" "$work/old/App.dll"
cp "$work/samples/native_starts_programs.dll" "$work/new/App.dll"
# The start of a .NET file and nothing more.
head -c 600 "$work/samples/plain.dll" > "$work/new/cut off.dll"
bash scripts/scan-dotnet.sh "$work/out" "$work/new" "$work/old" || exit 1
fail=0
expect() { # what, expected, found
  [ "$2" = "$3" ] && return
  echo "$1: expected $2, got $3" >&2
  fail=1
}
expect "what each file does" '[["App.dll","read",["Starts other programs."]],["cut off.dll","unread",[]]]' \
  "$(jq -c '[.files[] | [.file, .status, [.does[].words]]]' "$work/out.capa.json")"
expect "what is new" '["Starts other programs."]' "$(jq -c .added "$work/out.capa.json")"
expect "the code" '[["App.dll","1-App.dll.cs"],["cut off.dll",null]]' \
  "$(jq -c '[.files[] | [.file, .code]]' "$work/out.code.json")"
grep -q 'new ProcessStartInfo("ls")' "$work/out.code/1-App.dll.cs" || { echo "the code misses the call" >&2; fail=1; }
grep -q '^+.*ProcessStartInfo' "$work/out.code.diff" || { echo "the difference misses the call" >&2; fail=1; }
grep -q '^-.*TcpListener' "$work/out.code.diff" || { echo "the difference misses the old call" >&2; fail=1; }
[ "$fail" -eq 0 ] && echo ".NET code: read, compared with the old version, and an unreadable file is named"
exit "$fail"
