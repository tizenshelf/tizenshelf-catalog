#!/usr/bin/env bash
# The dynamic run's jail (jail.sh) holds: a package's code cannot write the workspace, the runner's
# step command files or home, cannot remount them read-write, not even from a namespace of its own,
# and its stdout still comes through. Needs unprivileged user namespaces.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
mark="jail-test-$$"
# shellcheck disable=SC2016 # for the shell in the jail
out=$(bash scripts/jail.sh sh -c '
  for target in "$PWD" "${RUNNER_TEMP:-$PWD}" "$HOME"; do
    touch "$target/$1" 2> /dev/null && echo "wrote $target"
    mount -o remount,bind,rw "$target" 2> /dev/null && echo "remounted $target"
    unshare --user --map-root-user --mount sh -c "mount -o remount,bind,rw \"$0\" && touch \"$0/$1\"" "$target" "$1" \
      2> /dev/null && echo "remounted $target from a namespace of its own"
  done
  touch /tmp/scratch && echo "result"
' sh "$mark")
fail=0
for target in "$PWD" "${RUNNER_TEMP:-$PWD}" "$HOME"; do
  if [ -e "$target/$mark" ]; then
    echo "the jail let a write through to $target" >&2
    rm -f "$target/$mark"
    fail=1
  fi
done
if [ "$out" != "result" ]; then
  echo "unexpected output from the jail: $out" >&2
  fail=1
fi
[ "$fail" -eq 0 ] && echo "jail: read-only, no remount, stdout passes"
exit "$fail"
