#!/usr/bin/env bash
# Fails unless each native app that was scanned into OUT has the proof of scripts/origin.sh: a
# workflow of its own public repository built the file on a computer of GitHub (docs/review.md).
#   bash scripts/require-origin.sh OUT
set -uo pipefail
shopt -s nullglob
fail=0
for file in "${1:?the folder of the scan}"/*.origin.json; do
  [ "$(jq -r .status "$file")" = workflow ] && continue
  echo "::error::$(basename "$file" .origin.json) cannot be listed: $(jq -r '.why // "its origin could not be read"' "$file"). See \"Native apps\" in docs/review.md."
  fail=1
done
exit "$fail"
