#!/usr/bin/env bash
# Reads the ARM code of every native app that a pull request adds or updates (scripts/scan-arm.sh) and
# writes the results to arm-out/. An ARM file that cannot be read makes the check red: its author could
# have made it that way. HEAD is the pull request's merge commit, its first parent is main.
# Environment: TOOLS (a built tizenshelf checkout).
#   bash scripts/arm-pr.sh --list      only prints those entries, without TOOLS
set -euo pipefail
# The entries of native apps, one path on each line.
native_entries() {
  git diff --no-renames --name-only --diff-filter=AM HEAD^1 HEAD -- 'apps/*.json' | while read -r entry; do
    if jq -e '.kind == "tpk"' "$entry" > /dev/null; then echo "$entry"; fi
  done
}
if [ "${1:-}" = --list ]; then
  native_entries
  exit
fi
: "${TOOLS:?}"
fetch() { bash scripts/retry.sh node "$TOOLS/packages/catalog-tools/dist/cli.js" fetch-artifact --entry "$1" --out "$2"; }
rm -rf arm-out arm-work
mkdir arm-out
entries=$(native_entries)
unread=0
while read -r entry; do
  id=$(basename "$entry" .json)
  mkdir -p "arm-work/$id/new" "arm-work/$id/old"
  fetch "$entry" "arm-work/$id/new"
  previous=()
  if git show "HEAD^1:$entry" > "arm-work/$id/old.json" 2> /dev/null; then
    # A listed version that is gone from its address: everything in the new one is shown as new.
    if fetch "arm-work/$id/old.json" "arm-work/$id/old"; then previous=("arm-work/$id/old"); fi
  fi
  bash scripts/scan-arm.sh "arm-out/$id" "arm-work/$id/new" "${previous[@]}"
  { echo "## $id"; cat "arm-out/$id.arm.md"; } >> "${GITHUB_STEP_SUMMARY:-/dev/stdout}"
  if jq -e 'any(.files[]; .status == "unread")' "arm-out/$id.arm.json" > /dev/null; then
    echo "::error::$id has ARM code that could not be read; the summary of this run names the file."
    unread=1
  fi
done <<< "$entries"
exit "$unread"
