#!/usr/bin/env bash
# Signs the timestamp (and a targets file that is new) with Sigstore for
# the transparency log, then commits the site folder to the gh-pages branch
# locally. It does not push: the workflow does that in its last step, the only
# one that holds the write token.
# Environment: SITE (the gh-pages checkout), RUN_URL (for the commit message).
set -euo pipefail
: "${SITE:?}" "${RUN_URL:?}"

sign() {
  cosign sign-blob --yes --bundle "$1.sigstore.json" "$1" > /dev/null
}

sign "$SITE/timestamp.json"
# A targets file is signed for the log once, when it is new.
targets=$(git -C "$SITE" ls-files --others --exclude-standard | grep -E '^[0-9]+\.targets\.json$' | sort -V | tail -1 || true)
if [ -n "$targets" ]; then
  sign "$SITE/$targets"
fi

cd "$SITE"
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add -A
if git diff --cached --quiet; then
  echo "Nothing to publish."
  exit 0
fi
git commit -q -m "publish: $RUN_URL"
