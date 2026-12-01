#!/usr/bin/env bash
# Installs the yara-x command line (yr) from a pinned release, checked against
# the digest GitHub lists for that file. Adds it to the PATH of later steps.
set -euo pipefail
VERSION=v1.25.0
SHA256=d41f47bf8f22fd68c70ca4d72c1d26276a81b247b23afb48acc19944ac2a3cd8
: "${RUNNER_TEMP:?}" "${GITHUB_PATH:?}"
archive="$RUNNER_TEMP/yara-x.tar.gz"
curl -sSfL --retry 5 --retry-all-errors --retry-delay 5 -o "$archive" \
  "https://github.com/VirusTotal/yara-x/releases/download/$VERSION/yara-x-$VERSION-x86_64-unknown-linux-gnu.tar.gz"
echo "$SHA256  $archive" | sha256sum -c -
mkdir "$RUNNER_TEMP/yara-x"
tar -xzf "$archive" -C "$RUNNER_TEMP/yara-x"
echo "$RUNNER_TEMP/yara-x" >> "$GITHUB_PATH"
