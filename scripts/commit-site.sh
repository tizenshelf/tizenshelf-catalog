#!/usr/bin/env bash
# Commits the site folder to the gh-pages branch locally. It does not push: the
# workflow does that in its last step, the only one that holds the write token.
# The metadata is already signed: each file carries its Sigstore bundle.
# Environment: SITE (the gh-pages checkout), RUN_URL (for the commit message).
set -euo pipefail
: "${SITE:?}" "${RUN_URL:?}"

cd "$SITE"
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add -A
if git diff --cached --quiet; then
  echo "Nothing to publish."
  exit 0
fi
git commit -q -m "publish: $RUN_URL"
