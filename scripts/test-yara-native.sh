#!/usr/bin/env bash
# The rules for native apps (yara/native.yar): each source in yara/tests/native, compiled, matches the
# rule it is named after, and the plain ones match none. Then the public rules find one text that they
# know, and a folder that cannot be read is an error, never clean.
# Needs yr (install-yara-x.sh), the .NET SDK, clang and, for the jail, unprivileged user namespaces.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
# Not under /tmp: the jail has a /tmp of its own.
work=$(mktemp -d "${RUNNER_TEMP:-$PWD}/yara-native-XXXXXX")
trap 'rm -rf "$work"' EXIT
bash scripts/build-samples.sh "$work/samples" yara/tests/native/* || exit 1
# A library without its list of sections: the count in its header, two bytes at 48, is zero.
cp "$work/samples/plain.o" "$work/samples/native_hides_its_code.o"
printf '\0\0' | dd of="$work/samples/native_hides_its_code.o" bs=1 seek=48 conv=notrunc status=none
fail=0
for file in "$work"/samples/*; do
  name=$(basename "$file")
  expected=${name%.*}
  [ "$expected" = plain ] && expected=""
  found=$(yr scan yara/native.yar "$file" | cut -d ' ' -f 1 | paste -sd ' ')
  if [ "$found" != "$expected" ]; then echo "$name: expected '$expected', got '$found'" >&2; fail=1; fi
done
mkdir "$work/known"
printf 'a discord-c2/test/main/delievery.go b' > "$work/known/file"
found=$(bash scripts/scan-yara-public.sh "$work/known" | jq -c '[.matches[] | [.rule, .file]]')
if [ "$found" != '[["VOLEXITY_Apt_Malware_Linux_Disgomoji_Loader","file"]]' ]; then
  echo "the public rules: got $found" >&2
  fail=1
fi
mkdir -m 000 "$work/closed"
if bash scripts/scan-yara-public.sh "$work/closed" > /dev/null 2>&1; then
  echo "a folder that cannot be read passed as clean" >&2
  fail=1
fi
[ "$fail" -eq 0 ] && echo "native rules: hits and misses as expected"
exit "$fail"
