#!/usr/bin/env bash
# A package whose dynamic run never ends (here: tools that hang, with a child of their own) is
# cut off at the per-entry limit, named as not finished, and nothing it started is left running;
# the job goes on. Needs unprivileged user namespaces, like the jail.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
# Not under /tmp: the jail has a /tmp of its own.
work=$(mktemp -d "${RUNNER_TEMP:-$PWD}/dynamic-limit-XXXXXX")
trap 'rm -rf "$work"' EXIT
mark="dynamic-limit-$$"
mkdir -p "$work/tools/packages/catalog-tools/dist" "$work/repo/apps"
cat > "$work/tools/packages/catalog-tools/dist/cli.js" << EOF
if (process.argv[2] === "fetch-artifact") process.exit(0);
// A child that outlives nothing, and a parent that never ends.
require("child_process").spawn("sleep", ["300", "$mark"], { stdio: "ignore" });
setInterval(function () {}, 1000);
EOF
cp -r scripts "$work/repo/"
(
  cd "$work/repo" || exit 1
  git init -q && git config user.name test && git config user.email test@example.invalid
  git commit -q --allow-empty -m base
  echo '{}' > apps/stuck-app.json
  git add apps && git commit -q -m change
) || exit 1
started=$SECONDS
# The outer limit only keeps a regression from hanging this check.
out=$(cd "$work/repo" && TOOLS="$work/tools" ENTRY_LIMIT=3 timeout -s KILL 60 bash scripts/dynamic-pr.sh 2>&1)
took=$((SECONDS - started))
fail=0
if [ "$out" != "dynamic run of stuck-app did not finish within 3 s" ]; then
  echo "unexpected output: $out" >&2
  fail=1
fi
# Cut off at the limit; the rest is git and starting node on a shared runner.
if [ "$took" -gt 15 ]; then
  echo "the run took $took s for a limit of 3 s" >&2
  fail=1
fi
sleep 1
if pgrep -f -- "$mark" > /dev/null; then
  echo "a process the run started is still running" >&2
  fail=1
fi
[ "$fail" -eq 0 ] && echo "dynamic run: a stuck package is cut off at its limit, nothing left running"
exit "$fail"
