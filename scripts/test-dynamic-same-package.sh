#!/usr/bin/env bash
# An entry whose package did not change (only its text or pictures did) gets no dynamic run; a
# changed package still does.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
work=$(mktemp -d "${RUNNER_TEMP:-$PWD}/dynamic-same-XXXXXX")
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/tools/packages/catalog-tools/dist" "$work/repo/apps"
# Fake tools: the fetch and the run only say that they were called.
cat > "$work/tools/packages/catalog-tools/dist/cli.js" << 'EOF'
if (process.argv[2] === "fetch-artifact") process.exit(0);
process.stdout.write("{}\n");
EOF
cp -r scripts "$work/repo/"
entry() { printf '{"name":"%s","artifact":{"sha256":"%s"}}\n' "$2" "$3" > "$work/repo/apps/$1.json"; }
(
  cd "$work/repo" || exit 1
  git init -q && git config user.name test && git config user.email test@example.invalid
  entry same-pkg Old aaaa && entry new-pkg Old bbbb
  git add apps && git commit -q -m base
  entry same-pkg New aaaa && entry new-pkg Old cccc
  git add apps && git commit -q -m change
) || exit 1
out=$(cd "$work/repo" && TOOLS="$work/tools" bash scripts/dynamic-pr.sh 2>&1)
fail=0
grep -qx "dynamic run of same-pkg skipped: the package did not change" <<< "$out" || { echo "FAIL: same package not skipped: $out"; fail=1; }
[ ! -e "$work/repo/dynamic-out/same-pkg.json" ] || { echo "FAIL: same package ran"; fail=1; }
[ -e "$work/repo/dynamic-out/new-pkg.json" ] || { echo "FAIL: changed package did not run: $out"; fail=1; }
[ "$fail" -eq 0 ] && echo "dynamic run: skipped for an unchanged package, run for a changed one"
exit "$fail"
