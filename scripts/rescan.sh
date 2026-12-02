#!/usr/bin/env bash
# Fetches every listed package again and scans it with ClamAV, signatures fetched now, and this
# repository's YARA rules: a package that was clean when it merged can match a newer signature.
# Writes out/rescan.json: {"matches":[{"id","sha256","findings":[...]}],"unfetched":[ids]}.
# Exits 2 when a scanner could not run, so the run fails instead of passing as clean.
# Environment: TOOLS (a built tizenshelf checkout).
set -uo pipefail
: "${TOOLS:?}"
catalog="node $TOOLS/packages/catalog-tools/dist/cli.js"
# The image scan-pr.sh pins.
CLAMAV_IMAGE="clamav/clamav:1.4@sha256:55e069d518bf0306ed598f1b8a3c686ec48dfa58361af2515ecc95df1ae0e9a8"

rm -rf out work
mkdir -p out work/pkgs
: > work/findings.tsv
unfetched=()
for entry in apps/*.json; do
  [ -e "$entry" ] || continue
  id=$(basename "$entry" .json)
  [[ "$id" =~ ^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$ ]] || continue
  if ! $catalog fetch-artifact --entry "$entry" --out "work/pkgs/$id" > "work/$id.fetch.log" 2>&1; then
    unfetched+=("$id")
    rm -rf "work/pkgs/$id"
  fi
done

# ClamAV over every package at once: one signature download. Lines read /scan/ID/PATH: SIGNATURE FOUND.
bash scripts/retry.sh docker pull -q "$CLAMAV_IMAGE" > /dev/null || exit 2
# shellcheck disable=SC2016 # for the shell in the container
docker run --rm -v "$PWD/work/pkgs:/scan:ro" "$CLAMAV_IMAGE" sh -c '
  for wait in 20 60 0; do
    freshclam --quiet && exec clamscan --recursive --infected --no-summary --max-filesize=1000M --max-scansize=1000M --alert-exceeds-max=yes /scan
    [ "$wait" -eq 0 ] || sleep "$wait"
  done
  exit 2' > work/clamav.log 2>&1
case $? in 0 | 1) ;; *) cat work/clamav.log >&2; echo "ClamAV could not scan" >&2; exit 2 ;; esac
sed -n 's|^/scan/\([^/]*\)/\(.*\): \(.*\) FOUND$|\1\tClamAV: \3 in \2|p' work/clamav.log >> work/findings.tsv

# YARA: a failed rule file is an error, never a clean package. Lines read RULE work/pkgs/ID/PATH.
for rules in yara/*.yar; do
  yr scan --recursive "$rules" work/pkgs > work/yara.log 2>&1 || { cat work/yara.log >&2; exit 2; }
  sed -n 's|^\([A-Za-z0-9_]*\) work/pkgs/\([^/]*\)/\(.*\)$|\2\tYARA: \1 in \3|p' work/yara.log >> work/findings.tsv
done

sort -u work/findings.tsv | jq -R -s --argjson unfetched "$(printf '%s\n' "${unfetched[@]}" | jq -R -s 'split("\n") | map(select(. != ""))')" '
  split("\n") | map(select(. != "") | split("\t") | {id: .[0], finding: .[1]})
  | group_by(.id) | map({id: .[0].id, findings: map(.finding)})
  | {matches: ., unfetched: $unfetched}' > work/rescan.json
# Each match carries the sha256 of the package it is about, so a new version is a new report.
jq -n 'reduce inputs as $e ({}; . + {($e.id): $e.artifact.sha256})' apps/*.json > work/hashes.json
jq --slurpfile h work/hashes.json '.matches |= map(. + {sha256: ($h[0][.id] // "")})' work/rescan.json > out/rescan.json
jq -r '"\(.matches | length) packages matched; not fetched: \(.unfetched | join(", "))"' out/rescan.json
