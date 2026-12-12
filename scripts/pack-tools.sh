#!/usr/bin/env bash
# Packs the built catalog tools of a tizenshelf checkout into one tar whose bytes depend only on
# the files: sorted names, no times, no owners. Its SHA-256 must equal tools.sha256, which was
# taken from a build of the pinned commit made apart from these workflows.
#   scripts/pack-tools.sh <tizenshelf checkout> <out.tar>
set -euo pipefail
out=$(realpath -m "$2")
cd "$1"
tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner --mode=u+rwX,go+rX,go-w --format=gnu -cf "$out" \
  packages/core/package.json packages/core/dist packages/core/ca \
  packages/runtime/package.json packages/runtime/dist packages/store/src/service/trusted-root.json \
  packages/catalog-tools/package.json packages/catalog-tools/dist node_modules/@tizenshelf \
  node_modules/tldts node_modules/tldts-core
