#!/usr/bin/env bash
# Scans every app entry a pull request adds or changes and writes out/report.md
# and out/decision.json. Runs without secrets and with a read-only token.
# Environment: TOOLS (a built tizenshelf checkout), PR_AUTHOR and UPDATE_BOT (the
# pull request's author and the update bot's login), PR_HEAD_SHA (the commit being scanned), DYNAMIC_DIR
# (the dynamic job's results, optional); GH_TOKEN (read-only: the urgent field of the update bot's
# pull request, and the review's questions to GitHub), PR_NUMBER and OWNER_ID (see below). The base is the merge
# commit's first parent, which is what the pull request would change on main
# today, not the possibly older commit the branch started from.
set -uo pipefail

# The weekly canary (CANARY=1) takes the first listed app as if it were new: the base is the empty tree.
if [ -n "${CANARY:-}" ]; then
  BASE_SHA=4b825dc642cb6eb9a060e54bf8d69288fbee4904
  ENTRIES=$(find apps -name '*.json' | sort | head -n 1)
else
  BASE_SHA=$(git rev-parse HEAD^1)
  ENTRIES='apps/*.json'
fi
: "${TOOLS:?}" "${PR_AUTHOR:?}" "${UPDATE_BOT:?}" "${PR_HEAD_SHA:?}"
[[ "$PR_HEAD_SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "PR_HEAD_SHA is not a commit" >&2; exit 2; }
catalog="node $TOOLS/packages/catalog-tools/dist/cli.js"
# The two commands that download: a server that refuses once is asked again.
download="bash scripts/retry.sh $catalog"
OSV_IMAGE="ghcr.io/google/osv-scanner:v2.0.0@sha256:ceea4d7c57dcb4ab65453445f7a3155d0cc9ccef66a098a516ac264677d4b61f"

# Prints one line per YARA match in directory $1: rule, file, first 16 hex digits of the file's hash,
# tab separated. Fails when yr fails, so a broken rule is never taken for a clean package. The rules
# are this repository's own (yara/*.yar), the PR's copy of them: a pull request that changes them
# touches more than app entries, which never merges alone.
# A package with native files (.dll, .so) is also read with the public rules (scan-yara-public.sh),
# which know Windows and Linux programs and say little about a web app.
yara_scan() {
  local rules rule file native
  for rules in yara/*.yar; do
    yr scan --recursive "$rules" "$1" > "$1.yr" || return 1
    while read -r rule file; do
      [ -n "$rule" ] || continue
      printf '%s\t%s\t%s\n' "$rule" "${file#"$1"/}" "$(sha256sum -- "$file" | cut -c1-16)"
    done < "$1.yr"
    rm -f "$1.yr"
  done
  native=$(node scripts/native-files.js "$1") || return 1
  [ -n "$native" ] || return 0
  bash scripts/scan-yara-public.sh "$1" > "$1.yara-public.json" || return 1
  jq -r '.matches[] | [.rule, .file, .sha256[:16]] | @tsv' "$1.yara-public.json"
}

rm -rf out work
mkdir -p out work
# An empty Docker login for every image here (OSV, the rebuild's, ClamAV's): a runner's stored Docker
# Hub login went bad on 16 Dec 2026 ("authentication required - incorrect username or password")
# and refused even public images, which showed only as "ClamAV error".
DOCKER_CONFIG=$(mktemp -d)
export DOCKER_CONFIG
# The OSV image, pulled once with retries; a pull that still fails shows up as a scanner error.
bash scripts/retry.sh docker pull -q "$OSV_IMAGE" || true
# wouldMerge records whether every entry passed the merge rule; report.yml decides
# whether that is then acted on. finished says whether every entry was scanned to its end; when it
# is false, scan.yml ends red after the upload, so nothing merges until the scan ran again.
would_merge=true
finished=true

# The scan of an entry ends here without a verdict: $1 says why, with the start of the log $2. When
# an outside service refused every try, its error (scripts/retry.sh) is repeated outside the log:
# rerun.yml reads it and runs the job once more.
not_finished() {
  {
    echo "**The scan of this entry did not finish.** $1:"
    echo
    sed 's/^/    /' "$2" | head -20
    echo
  } >> out/report.md
  grep -m 1 '^::error title=outside service::' "$2" || true
  would_merge=false
  finished=false
}

# Renames are shown as a removal and an addition, so a renamed entry is scanned
# as the new app it is; a removal or any other status is never merged alone.
changed=()
while IFS=$'\t' read -r status file; do
  case "$status" in
    A | M) changed+=("$file") ;;
    *)
      echo "The change \`$status\` of \`$file\` needs a person." >> out/report.md
      would_merge=false
      ;;
  esac
done < <(git diff --no-renames --name-status "$BASE_SHA" HEAD -- "$ENTRIES")
if [ "${#changed[@]}" -eq 0 ]; then
  echo "No app entry was added or changed, so there is nothing to scan." >> out/report.md
  would_merge=false
fi

# Only a person calls a version urgent (docs/review.md). On the update bot's pull request that is the
# owner, by the label "urgent" and the comment "Urgent: <reason>": scripts/urgent.js reads both through
# the API and checks that the field says exactly that. Otherwise the scan fails; a failed scan posts no
# review card, and without the card nothing merges, whoever approves it. The review then names the
# owner as the one who called it urgent, so the owner still approves the version. The read-only token
# goes to that check alone, never to the scanners.
token=${GH_TOKEN:-}
unset GH_TOKEN
declare -A urgent_by=()
if [ "$PR_AUTHOR" = "$UPDATE_BOT" ]; then
  for entry in "${changed[@]}"; do
    if jq -e 'has("urgent")' "$entry" > /dev/null; then
      if ! by=$(GH_TOKEN="$token" REPO="${GITHUB_REPOSITORY:-}" node scripts/urgent.js check "$entry"); then
        echo "::error::$entry: only the owner's label and comment make a version of the update bot urgent"
        exit 1
      fi
      urgent_by[$entry]=$by
    fi
  done
fi

# The hosts the owner accepted for every app, as the base commit has them: a pull request cannot
# add a host to the list that its own scan reads.
accepted_args=()
if git show "$BASE_SHA:accepted-hosts.json" > work/accepted-hosts.json 2> /dev/null; then
  accepted_args=(--accepted-hosts work/accepted-hosts.json)
fi

for entry in "${changed[@]}"; do
  id=$(basename "$entry" .json)
  if ! [[ "$id" =~ ^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$ ]]; then
    echo "The file name \`${entry}\` is not a valid app id." >> out/report.md
    would_merge=false
    continue
  fi
  dir="work/$id"
  mkdir -p "$dir/new" "$dir/old"
  echo "# Entry \`$id\`" >> out/report.md
  echo >> out/report.md

  # The same tools, from the pinned tizenshelf commit, for the new and the old version.
  if ! $download fetch-artifact --entry "$entry" --out "$dir/new" --keep "$dir/artifact" >"$dir/fetch.log" 2>&1; then
    not_finished "The artifact could not be fetched or does not match its pinned size and hash" "$dir/fetch.log"
    continue
  fi
  # The icon and screenshots: pinned like the artifact, checked like it, never merged unchecked.
  if ! $download check-media --entry "$entry" >"$dir/media.log" 2>&1; then
    not_finished "The icon or a screenshot could not be fetched, does not match its pin, or is not a PNG or JPEG within the limits" "$dir/media.log"
    continue
  fi
  previous_args=()
  if git cat-file -e "$BASE_SHA:$entry" 2>/dev/null; then
    git show "$BASE_SHA:$entry" > "$dir/previous.json"
    if $download fetch-artifact --entry "$dir/previous.json" --out "$dir/old" >"$dir/fetch-old.log" 2>&1; then
      previous_args=(--previous "$dir/previous.json" --previous-dir "$dir/old")
    else
      echo "The earlier version could not be fetched, so this is reviewed like a new app." >> out/report.md
    fi
  fi

  if ! yara_scan "$dir/new" > "$dir/yara.txt" 2> "$dir/yara.log"; then
    not_finished "YARA could not scan the package" "$dir/yara.log"
    continue
  fi
  # What each public rule says about itself, for the card and the reader.
  if [ -f "$dir/new.yara-public.json" ]; then cp "$dir/new.yara-public.json" "out/$id.yara-public.json"; fi
  yara_args=(--yara "$dir/yara.txt")
  if [ "${#previous_args[@]}" -gt 0 ] && yara_scan "$dir/old" > "$dir/yara-previous.txt" 2>> "$dir/yara.log"; then
    yara_args+=(--yara-previous "$dir/yara-previous.txt")
  fi

  # The dynamic run happened in another job (the package's code runs there); its result is data
  # that the review checks for shape, entry and file before it believes a word of it.
  dynamic_args=()
  if [ -n "${DYNAMIC_DIR:-}" ] && [ -f "$DYNAMIC_DIR/$id.json" ]; then
    dynamic_args=(--dynamic "$DYNAMIC_DIR/$id.json")
  fi

  # Rebuilt from the source tag, when the entry says how: the source is fetched with the network,
  # the build steps run in a container with none.
  rebuild_args=()
  if jq -e '.build' "$entry" > /dev/null; then
    if $catalog rebuild --entry "$entry" --artifact "$dir/artifact" --out "$dir/rebuild.json" >"$dir/rebuild.log" 2>&1; then
      rebuild_args=(--rebuild "$dir/rebuild.json")
    fi
  fi

  # ClamAV with the signatures the cache keeps, brought up to date first (scripts/clamscan-dir.sh).
  clamav=clean
  bash scripts/clamscan-dir.sh "$dir/new" > "$dir/clamav.log" 2>&1
  case $? in 0) ;; 1) clamav=infected ;; *) clamav=error ;; esac

  # OSV asks osv.dev: an exit other than clean (0), vulnerable (1) or nothing to scan (128) is tried again.
  for wait in 20 60 0; do
    docker run --rm -v "$PWD/$dir/new:/scan:ro" "$OSV_IMAGE" scan source --recursive --format json /scan >"$dir/osv.json" 2>"$dir/osv.log"
    code=$?
    case $code in 0 | 1 | 128) break ;; esac
    [ "$wait" -eq 0 ] || sleep "$wait"
  done
  case $code in 0 | 128) osv=clean ;; 1) osv=vulnerable ;; *) osv=error ;; esac
  # The scanners' own words go into the scan-out artifact, so an error says why.
  for log in clamav osv yara; do cp "$dir/$log.log" "out/$id.$log.log"; done
  if [ -s "$dir/osv.json" ]; then cp "$dir/osv.json" "out/$id.osv.json"; fi

  # A native app with .NET code: what the code can do, the code itself for the reviewer and, for an
  # update, what changed in it (scripts/scan-dotnet.sh). The three stay in the scan-out artifact.
  if ! dotnet=$(node scripts/native-files.js "$dir/new" dotnet 2> "$dir/dotnet.log"); then
    not_finished "The files of the package could not be listed" "$dir/dotnet.log"
    continue
  fi
  if [ -n "$dotnet" ]; then
    old=()
    if [ "${#previous_args[@]}" -gt 0 ]; then old=("$dir/old"); fi
    if ! timeout 1500 bash scripts/scan-dotnet.sh "out/$id" "$dir/new" "${old[@]}" > "$dir/dotnet.log" 2>&1; then
      not_finished "The .NET code could not be read" "$dir/dotnet.log"
      continue
    fi
    if [ "$osv" != error ] && [ -s "$dir/osv.json" ] &&
      ! node scripts/dotnet-packages.js "$dir/osv.json" "$dir/new" > "out/$id.packages.json" 2> "$dir/dotnet.log"; then
      not_finished "The list of .NET packages could not be read" "$dir/dotnet.log"
      continue
    fi
  fi

  # Whether the project's own workflow built a native app, each file of it (scripts/origin.sh). The
  # catalog lists no other (require-origin.sh). The token is read-only and goes to this command alone.
  packages=("$dir/artifact")
  for file in "$dir"/artifact.tizen-*; do if [ -f "$file" ]; then packages+=("$file"); fi; done
  if jq -e '.kind == "tpk"' "$entry" > /dev/null &&
    ! GH_TOKEN="$token" bash scripts/retry.sh bash scripts/origin.sh "$entry" "out/$id.origin.json" "${packages[@]}" > "$dir/origin.log" 2>&1; then
    not_finished "GitHub could not say where the package was built" "$dir/origin.log"
    continue
  fi

  # The review asks GitHub about the source; the read-only token only raises the rate limit (without
  # it, a shared runner address ran out and the facts were "unconfirmed"). It goes to this command
  # alone: never exported, so no scanner, rebuild or container gets it.
  if GITHUB_TOKEN="$token" $catalog review --entry "$entry" --dir "$dir/new" "${previous_args[@]}" \
    "${yara_args[@]}" "${dynamic_args[@]}" "${rebuild_args[@]}" "${accepted_args[@]}" --scanned-sha "$PR_HEAD_SHA" --revocations revocations.json --artifact "$dir/artifact" --pr-author "${urgent_by[$entry]:-$PR_AUTHOR}" --bot "$UPDATE_BOT" \
    --clamav "$clamav" --osv "$osv" --report "$dir/report.md" --decision "$dir/decision.json" >"$dir/review.log" 2>&1; then
    cat "$dir/report.md" >> out/report.md
    grep -q '"wouldMerge":true' "$dir/decision.json" || would_merge=false
  else
    not_finished "The review failed" "$dir/review.log"
  fi
done

label=needs-review
[ "$would_merge" = true ] && label=auto-merge
printf '{"label":"%s","finished":%s,"wouldMerge":%s,"scannedSha":"%s","baseSha":"%s"}\n' "$label" "$finished" "$would_merge" "$PR_HEAD_SHA" "$BASE_SHA" > out/decision.json
echo "$label"
