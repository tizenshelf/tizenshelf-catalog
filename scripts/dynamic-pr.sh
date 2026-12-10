#!/usr/bin/env bash
# Runs every app entry a pull request adds or changes in the Tizen emulator (the package's own code
# runs here) and writes dynamic-out/<id>.json. This job has no secrets and decides nothing: the scan
# job reads these files as data and checks their shape, the entry and the file they are about.
# Environment: TOOLS (a built tizenshelf checkout), OUT (the results folder, dynamic-out by default).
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
OUT=${OUT:-dynamic-out}
rm -rf "$OUT" work-dynamic
mkdir -p "$OUT" work-dynamic
# The plan: four clock settings of three minutes each, watched at the same time, plus starting the
# browsers. A run past ENTRY_LIMIT did not finish: it is killed with everything in its jail, and
# the next entry runs. No run starts that could not end within RUN_BUDGET, so the job ends within its timeout
# with the results it has, and the entries left are named.
ENTRY_LIMIT=${ENTRY_LIMIT:-900}
RUN_BUDGET=${RUN_BUDGET:-2700}

while IFS=$'\t' read -r status file; do
  case "$status" in A | M) ;; *) continue ;; esac
  id=$(basename "$file" .json)
  [[ "$id" =~ ^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$ ]] || continue
  # The same package as before (only the entry's text or pictures changed): its code already had
  # its dynamic run when that package was listed, so there is nothing new to watch.
  if [ "$status" = M ]; then
    before=$(git show "$BASE_SHA:$file" 2> /dev/null | jq -r '.artifact.sha256 // empty' 2> /dev/null)
    after=$(jq -r '.artifact.sha256 // empty' "$file" 2> /dev/null)
    if [ -n "$after" ] && [ "$before" = "$after" ]; then
      echo "dynamic run of $id skipped: the package did not change"
      continue
    fi
  fi
  if [ $((SECONDS + ENTRY_LIMIT)) -gt "$RUN_BUDGET" ]; then
    echo "dynamic run of $id not started: no time left in this job"
    continue
  fi
  mkdir -p "work-dynamic/$id"
  if "${catalog[@]}" fetch-artifact --entry "$file" --out "work-dynamic/$id/pkg" > "work-dynamic/$id/fetch.log" 2>&1; then
    # Three minutes per clock setting, as the plan says. The package's code runs in the jail
    # (scripts/jail.sh); the result leaves through its stdout into a shell variable and is written
    # to disk only after the jail is gone, so no process of the package can touch the file.
    # SIGKILL at once: the run inside is the jail's init, which ignores SIGTERM, and on the runner
    # a SIGTERM ended nothing (only the SIGKILL 30 s later did). A killed unshare takes the whole
    # jail with it (--kill-child).
    result=$(timeout -s KILL "$ENTRY_LIMIT" bash scripts/jail.sh \
      "${catalog[@]}" dynamic-run --entry "$file" --dir "work-dynamic/$id/pkg" --duration-ms 180000 --out - \
      2> "work-dynamic/$id/run.log")
    status=$?
    if [ "$status" -eq 0 ]; then
      printf '%s\n' "$result" > "$OUT/$id.json"
    elif [ "$status" -eq 124 ] || [ "$status" -eq 137 ]; then
      echo "dynamic run of $id did not finish within $ENTRY_LIMIT s"
    else
      echo "dynamic run of $id failed"
    fi
  fi
done < <(git diff --no-renames --name-status "$BASE_SHA" HEAD -- "$ENTRIES")
