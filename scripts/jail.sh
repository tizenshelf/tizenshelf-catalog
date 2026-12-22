#!/usr/bin/env bash
# Runs a command that runs a package's own code (the dynamic run) in a jail and passes its stdout
# through, for SECONDS at most: then everything in the jail is killed and the exit code is 137. Its
# own pid namespace: everything in it dies with the command. Every mount is read-only
# (the workspace with the scripts the job is still reading, the runner's step command files, home,
# the tools, the tool cache) and /tmp and /dev/shm are private, so nothing the package writes
# outlives the jail or reaches a later step. Only then does the command start, as an ordinary user
# with no capabilities: root of the namespace could remount a read-only folder read-write, an
# ordinary user cannot, and a namespace it makes for itself keeps the mounts locked.
# The command gets none of the user's extra groups, and the runner's container engines and user
# services are not there. Only root can drop groups, so sudo starts it. The limit is inside sudo, as
# the ordinary user, and a shell there makes an exit code of it: no signal has to pass through sudo.
# (GNU's timeout ends with 137 after a SIGKILL, the one of Ubuntu 26.04 with 124.)
# The command sees only the variables named here, none of the runner's others: PATH, HOME
# (Playwright's browser is in ~/.cache) and TOOLS (for waiting-pictures.js).
# Chromium's crash handler needs a config folder it can create, and home is read-only: without
# XDG_CONFIG_HOME in the private /tmp, a runner whose home has none yet cannot start the browser.
# Usage: jail.sh SECONDS COMMAND [ARGS...]
set -uo pipefail
limit=$1
shift
# shellcheck disable=SC2016 # the variables are for the shells inside
exec sudo setpriv --reuid "$(id -u)" --regid "$(id -g)" --clear-groups \
  env -i PATH="$PATH" HOME="$HOME" TOOLS="${TOOLS:-}" \
  sh -c 'timeout -s KILL "$@"; code=$?; [ "$code" -eq 124 ] && code=137; exit "$code"' sh "$limit" \
  unshare --pid --fork --kill-child --mount-proc --mount --map-root-user sh -c '
  while read -r _ point _; do
    case "$point" in
      /proc | /proc/* | /sys | /sys/* | /dev | /dev/*) ;;
      *) mount -o remount,bind,ro "$point" 2> /dev/null || true ;;
    esac
  done < /proc/self/mounts
  mount -t tmpfs -o mode=1777 tmpfs /tmp && mount -t tmpfs -o mode=1777 tmpfs /dev/shm || exit 1
  for place in /run/docker.sock /run/docker /run/containerd /run/podman /run/user; do
    if [ -d "$place" ]; then mount -t tmpfs -o ro tmpfs "$place" || exit 1
    elif [ -e "$place" ]; then mount --bind /dev/null "$place" || exit 1; fi
  done
  exec unshare --user --map-user=1000 --map-group=1000 env XDG_CONFIG_HOME=/tmp/.config "$@"
' sh "$@"
