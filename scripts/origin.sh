#!/usr/bin/env bash
# Writes where a package was built to OUT, as JSON:
#   {"status": "workflow", "proof", "repository", "workflow", "ref", "run"}   a workflow of the
#       entry's own public repository made exactly this file, on computers of GitHub. The proof is
#       "attestation", which GitHub signed (gh attestation verify), or "upload": GitHub's record that
#       the workflow itself put the file into the release. An author does nothing for the second one.
#   {"status": "unknown", "why"}   anything else, such as a file that a person uploaded. The catalog
#       does not list such an app.
# Ends with an error when GitHub could not be asked or a record does not verify.
# An app with several files has a PACKAGE for each: all need a proof, and the first one's is written.
# Environment: GH_TOKEN (read-only).
#   bash scripts/origin.sh ENTRY.json OUT PACKAGE...
set -uo pipefail
entry=${1:?the entry} out=${2:?the file to write}
shift 2
unknown() {
  jq -nc --arg why "$1" '{status: "unknown", why: $why}' > "$out"
  exit 0
}
repo=$(jq -r '.source.repo // empty' "$entry") && tag=$(jq -r '.source.tag // empty | @uri' "$entry") && files=$(jq '1 + (.files // [] | length)' "$entry") || exit 1
if [ "$#" -ne "$files" ]; then echo "The entry has $files files, and $# came to be checked" >&2; exit 1; fi
[ -n "$repo" ] || unknown "its source is not a repository on GitHub"
log=$(mktemp)
trap 'rm -f "$log"' EXIT

# The account that a workflow's own token uploads as. No person and no other app can use it.
ACTIONS_BOT=41898282
# Prints the proof "upload" of a file; nothing, with the reason in $log, when there is none.
uploaded() {
  local hash asset at run
  hash=$(sha256sum "$1" | cut -d ' ' -f 1) || return 1
  asset=$(gh api "repos/$repo/releases/tags/$tag" --jq "[.assets[] | select(.digest == \"sha256:$hash\")][0] // empty | {id: .uploader.id, at: .created_at}") || return 1
  if [ -z "$asset" ]; then echo "the release does not have this file" > "$log"; return 0; fi
  if [ "$(jq .id <<< "$asset")" != "$ACTIONS_BOT" ]; then echo "a person uploaded it, not the project's workflow" > "$log"; return 0; fi
  # The run that was at work when the file came.
  at=$(jq -r .at <<< "$asset")
  run=$(gh api "repos/$repo/actions/runs?per_page=100&created=%3C%3D$at" --jq "[.workflow_runs[]
    | select(.run_started_at <= \"$at\" and .updated_at >= \"$at\" and (.repository.private | not))][0] // empty
    | {status: \"workflow\", proof: \"upload\", repository: .repository.full_name, workflow: (.path | sub(\"@.*$\"; \"\")), ref: .head_branch, run: .html_url, id}") || return 1
  if [ -z "$run" ]; then echo "the run that built it cannot be found" > "$log"; return 0; fi
  if [ "$(gh api "repos/$repo/actions/runs/$(jq .id <<< "$run")/jobs?per_page=100" --jq '[.jobs[] | select(.runner_name != null and .runner_name != "") | .runner_group_name] | unique | join(",")')" != "GitHub Actions" ]; then
    echo "it was not built on a computer of GitHub" > "$log"
    return 0
  fi
  jq -c 'del(.id)' <<< "$run"
}

first=""
for package; do
  if found=$(gh attestation verify "$package" --repo "$repo" --format json 2> "$log"); then
    # The names come from the certificate, which GitHub filled in.
    built=$(jq -c '[.[].verificationResult.signature.certificate
      | select(.runnerEnvironment == "github-hosted" and .sourceRepositoryVisibilityAtSigning == "public")][0]
      | select(. != null) | {
        status: "workflow",
        proof: "attestation",
        repository: (.sourceRepositoryURI | ltrimstr("https://github.com/")),
        workflow: (.buildSignerURI | sub("^https://github.com/[^/]+/[^/]+/"; "") | sub("@.*$"; "")),
        ref: .sourceRepositoryRef,
        run: .runInvocationURI
      }' <<< "$found") || exit 1
    [ -n "$built" ] || unknown "it was not built on a computer of GitHub from a public repository"
    first=${first:-$built}
  elif grep -qE 'HTTP 404: Not Found \(https://api\.github\.com/repos/[^ ]*/attestations/|no attestations found' "$log"; then
    built=$(uploaded "$package") || { echo "GitHub did not answer about the release" >&2; exit 1; }
    [ -n "$built" ] || unknown "$(cat "$log")"
    first=${first:-$built}
  else
    cat "$log" >&2
    exit 1
  fi
done
echo "$first" > "$out"
