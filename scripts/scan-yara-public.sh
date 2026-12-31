#!/usr/bin/env bash
# Scans the folder DIR with the public YARA rules that YARA Forge collects (known malware, attack tools
# and packers, about 5,000 rules) and prints the matches as JSON:
#   {"release", "matches": [{"rule", "file", "sha256", "description", "reference", "score"}]}
# Needs yr (install-yara-x.sh). The rules are read from a pinned release and not kept here: many of
# their authors name no licence. yr reads the package in the jail (jail.sh), with no network.
# To move to a newer release, change the two lines below and run scripts/test-yara-native.sh.
#   bash scripts/scan-yara-public.sh DIR
set -euo pipefail
RELEASE=20261227
SHA256=9c94e3ef2c8308a09574737f51d1a8bb372d52424cb8b9f34a97f57a02b6b72c
: "${RUNNER_TEMP:?}"
dir=$(cd "${1:?a folder to scan}" && pwd)
here=$(dirname "$0")
rules="$RUNNER_TEMP/yara-forge-$RELEASE"
if [ ! -d "$rules" ]; then
  curl -sSfL --retry 5 --retry-all-errors --retry-delay 5 -o "$rules.zip" \
    "https://github.com/YARAHQ/yara-forge/releases/download/$RELEASE/yara-forge-rules-core.zip"
  echo "$SHA256  $rules.zip" | sha256sum -c - >&2
  mkdir "$rules.new"
  unzip -q "$rules.zip" -d "$rules.new"
  mv "$rules.new" "$rules"
fi
errors=$(mktemp)
trap 'rm -f "$errors"' EXIT
matches=$(bash "$here/jail.sh" 300 unshare --net --map-current-user \
  yr scan --disable-warnings --output-format json --print-meta --recursive \
  "$rules/packages/core/yara-rules-core.yar" "$dir" 2> "$errors") || { cat "$errors" >&2; exit 1; }
# yr says that it could not open a file and still ends with 0: that is not a clean package.
if [ -s "$errors" ]; then cat "$errors" >&2; exit 1; fi
# Each file that matched, with its hash.
hashes=$(jq -r '[.matches[].file] | unique[]' <<< "$matches" | while IFS= read -r file; do sha256sum -- "$file"; done |
  jq -R -s 'split("\n") | map(select(. != "") | {(.[66:]): .[:64]}) | add // {}')
jq --arg release "$RELEASE" --arg dir "$dir/" --argjson hashes "$hashes" '
  {release: $release, matches: [.matches[] | {
    rule, file: (.file | ltrimstr($dir)), sha256: $hashes[.file],
    description: (.meta.description // ""), reference: (.meta.reference // ""), score: (.meta.score // null)
  }]}' <<< "$matches"
