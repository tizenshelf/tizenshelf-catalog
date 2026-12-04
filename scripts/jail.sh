#!/usr/bin/env bash
# Runs a command that runs a package's own code (the dynamic run) in a jail and passes its stdout
# through. Its own pid namespace: everything in it dies with the command. Every mount is read-only
# (the workspace with the scripts the job is still reading, the runner's step command files, home,
# the tools, the tool cache) and /tmp and /dev/shm are private, so nothing the package writes
# outlives the jail or reaches a later step. Only then does the command start, as an ordinary user
# with no capabilities: root of the namespace could remount a read-only folder read-write, an
# ordinary user cannot, and a namespace it makes for itself keeps the mounts locked.
# Chromium's crash handler needs a config folder it can create, and home is read-only: without
# XDG_CONFIG_HOME in the private /tmp, a runner whose home has none yet cannot start the browser.
# Usage: jail.sh COMMAND [ARGS...]
set -uo pipefail
# shellcheck disable=SC2016 # the variables are for the shell in the namespace
exec unshare --pid --fork --kill-child --mount-proc --mount --map-root-user sh -c '
  while read -r _ point _; do
    case "$point" in
      /proc | /proc/* | /sys | /sys/* | /dev | /dev/*) ;;
      *) mount -o remount,bind,ro "$point" 2> /dev/null || true ;;
    esac
  done < /proc/self/mounts
  mount -t tmpfs -o mode=1777 tmpfs /tmp && mount -t tmpfs -o mode=1777 tmpfs /dev/shm || exit 1
  exec unshare --user --map-user=1000 --map-group=1000 env XDG_CONFIG_HOME=/tmp/.config "$@"
' sh "$@"
