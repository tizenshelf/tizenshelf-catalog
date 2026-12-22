#!/usr/bin/env bash
# The dynamic run's jail (jail.sh) holds: a package's code cannot write the workspace, the runner's
# step command files or home, cannot remount them read-write, not even from a namespace of its own,
# it has none of the user's extra groups and none of the runner's variables, the container engines'
# sockets are covered, it ends at its limit, and its stdout still comes through. Needs unprivileged user namespaces and sudo.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
mark="jail-test-$$"
# shellcheck disable=SC2016 # for the shell in the jail
out=$(OF_THE_RUNNER=1 bash scripts/jail.sh 60 sh -c '
  mark=$1
  shift
  for target; do
    touch "$target/$mark" 2> /dev/null && echo "wrote $target"
    mount -o remount,bind,rw "$target" 2> /dev/null && echo "remounted $target"
    unshare --user --map-root-user --mount sh -c "mount -o remount,bind,rw \"$0\" && touch \"$0/$1\"" "$target" "$mark" \
      2> /dev/null && echo "remounted $target from a namespace of its own"
  done
  [ -z "${OF_THE_RUNNER:-}" ] || echo "a variable of the runner"
  touch /tmp/scratch && echo "result"
' sh "$mark" "$PWD" "${RUNNER_TEMP:-$PWD}" "$HOME")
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

# Prints "connected" or the error's code. The path is relative: a socket's path is 107 bytes at most.
connect='require("net").connect(process.argv[1])
  .on("connect", () => { console.log("connected"); process.exit(); })
  .on("error", (error) => console.log(error.code));'
expect() {
  [ "$2" = "$3" ] && return
  echo "$1: expected $2, got $3" >&2
  fail=1
}
# A socket that only a group of this user allows. Nobody listens, so who may connect is refused
# (ECONNREFUSED) and who may not gets EACCES.
group=60000
with_group() {
  sudo setpriv --reuid "$(id -u)" --regid "$(id -g)" --groups "$group" \
    env PATH="$PATH" HOME="$HOME" "$@"
}
trap 'sudo rm -f "$mark.sock"' EXIT
node -e 'require("net").createServer().listen(process.argv[1], () => process.exit())' "./$mark.sock"
sudo chown "root:$group" "$mark.sock" && sudo chmod 660 "$mark.sock" || exit 1
expect "the group's socket outside the jail" ECONNREFUSED "$(with_group node -e "$connect" "./$mark.sock")"
expect "the group's socket in the jail" EACCES "$(with_group bash scripts/jail.sh 60 node -e "$connect" "./$mark.sock")"
# Docker's own socket is covered, whoever may use it: what is there refuses every connection.
if [ -S /run/docker.sock ]; then
  expect "Docker's socket in the jail" ECONNREFUSED "$(bash scripts/jail.sh 60 node -e "$connect" /run/docker.sock)"
else
  echo "no Docker here: its socket was not tried"
fi
# The code that dynamic-pr.sh reads as "did not finish".
bash scripts/jail.sh 1 sleep 60 2> /dev/null
expect "the exit code at the limit" 137 "$?"
[ "$fail" -eq 0 ] && echo "jail: read-only, no remount, no extra groups or variables, ends at its limit, stdout passes"
exit "$fail"
