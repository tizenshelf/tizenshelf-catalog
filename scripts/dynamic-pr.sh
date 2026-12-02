#!/usr/bin/env bash
# Runs every app entry a pull request adds or changes in the Tizen emulator (the package's own code
# runs here) and writes dynamic-out/<id>.json. This job has no secrets and decides nothing: the scan
# job reads these files as data and checks their shape, the entry and the file they are about.
# Environment: TOOLS (a built tizenshelf checkout).
set -uo pipefail

: "${TOOLS:?}"
# The weekly canary (CANARY=1) takes the first listed app as if it were new: the base is the empty tree.
if [ -n "${CANARY:-}" ]; then
  BASE_SHA=4b825dc642cb6eb9a060e54bf8d69288fbee4904
  ENTRIES=$(find apps -name '*.json' | sort | head -n 1)
else
  BASE_SHA=$(git rev-parse HEAD^1)
  ENTRIES='apps/*.json'
fi
catalog=(node "$TOOLS/packages/catalog-tools/dist/cli.js")
rm -rf dynamic-out work-dynamic
mkdir -p dynamic-out work-dynamic

while IFS=$'\t' read -r status file; do
  case "$status" in A | M) ;; *) continue ;; esac
  id=$(basename "$file" .json)
  [[ "$id" =~ ^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$ ]] || continue
  mkdir -p "work-dynamic/$id"
  if "${catalog[@]}" fetch-artifact --entry "$file" --out "work-dynamic/$id/pkg" > "work-dynamic/$id/fetch.log" 2>&1; then
    # Three minutes per clock setting, as the plan says. The package's code runs inside its own pid
    # namespace (everything in it dies when the supervisor ends) with the tools read-only; the result
    # leaves through the supervisor's stdout into a shell variable and is written to disk only after
    # the namespace is gone, so no process of the package can touch the file.
    # shellcheck disable=SC2016 # the $1 and $@ are for the inner shell
    result=$(unshare --pid --fork --kill-child --mount-proc --mount --map-root-user \
      sh -c 'mount --bind "$1" "$1" && mount -o remount,bind,ro "$1" && shift && exec "$@"' sh "$TOOLS" \
      "${catalog[@]}" dynamic-run --entry "$file" --dir "work-dynamic/$id/pkg" --duration-ms 180000 --out - \
      2> "work-dynamic/$id/run.log") && printf '%s\n' "$result" > "dynamic-out/$id.json" \
      || echo "dynamic run of $id failed"
  fi
done < <(git diff --no-renames --name-status "$BASE_SHA" HEAD -- "$ENTRIES")
