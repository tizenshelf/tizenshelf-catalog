#!/usr/bin/env bash
# Makes small/<name>.jpg of each picture in new/ (waiting-list.yml, job pictures). Each picture has a
# jail and a browser of its own, with no network, so a bad one can spoil only its own result. One
# that cannot be drawn, or takes over 30 seconds, gets small/<name>.refused and is not tried again.
# Environment: TOOLS (a tizenshelf checkout with its dependencies). Fails when the browser does not start.
set -uo pipefail
mkdir -p small
failed=0
for picture in new/*; do
  [ -f "$picture" ] || continue
  # The pictures that are left wait for the next run.
  [ "$SECONDS" -gt 300 ] && break
  name=$(basename "$picture")
  timeout -s KILL 30 bash scripts/jail.sh unshare --net --map-root-user \
    node scripts/waiting-pictures.js "$picture" | head -c 30000 | base64 -d > "$name.part"
  code=${PIPESTATUS[0]}
  if [ "$code" -eq 0 ]; then
    mv "$name.part" "small/$name.jpg"
    continue
  fi
  rm -f "$name.part"
  # Not refused, and the others go on: one picture that ends the browser badly must not stop them all.
  [ "$code" -eq 1 ] && { echo "::error::The browser did not start for $name."; failed=1; continue; }
  echo "::warning::$name cannot be drawn (exit $code)."
  echo "It cannot be drawn." > "small/$name.refused"
done
exit "$failed"
