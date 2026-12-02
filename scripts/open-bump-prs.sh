#!/usr/bin/env bash
# Opens one pull request per app entry the bump command changed in the working
# tree. Environment: UPDATE_BOT (the bot's login), UPDATE_BOT_ID (its user id),
# GH_TOKEN (the update App's token), REPO (owner/name), BASE (the default branch).
# Each commit is made through GitHub's contents API, so GitHub signs it as the
# App: the merge gate takes only verified commits, which a pushed commit with a
# borrowed name and email is not.
set -euo pipefail
: "${UPDATE_BOT:?}" "${UPDATE_BOT_ID:?}" "${GH_TOKEN:?}" "${REPO:?}" "${BASE:?}"

work=$(mktemp -d)
mapfile -t changed < <(git diff --name-only -- 'apps/*.json')
if [ "${#changed[@]}" -eq 0 ]; then
  echo "Every listed app is already on its newest version."
  exit 0
fi
for file in "${changed[@]}"; do
  git diff -- "$file" > "$work/$(basename "$file").patch"
done
git checkout -q -- apps

remote="https://x-access-token:${GH_TOKEN}@github.com/${REPO}.git"
for file in "${changed[@]}"; do
  id=$(basename "$file" .json)
  git apply "$work/$id.json.patch"
  version=$(jq -r '.source.tag // .source.version' "$file")
  branch="bump/${id}-$(printf '%s' "$version" | tr -c 'A-Za-z0-9._-' '-')"
  if git ls-remote --exit-code --heads "$remote" "$branch" > /dev/null 2>&1; then
    echo "$branch exists already."
    git checkout -q -- apps
    continue
  fi
  base_sha=$(gh api "repos/$REPO/git/ref/heads/$BASE" --jq .object.sha)
  gh api "repos/$REPO/git/refs" -f "ref=refs/heads/$branch" -f "sha=$base_sha" > /dev/null
  put=(-X PUT "repos/$REPO/contents/$file" -f "branch=$branch"
    -f "message=bump($id): $version

Resolved from GitHub and npm by the update bot." -f "content=$(base64 -w0 "$file")")
  if old=$(gh api "repos/$REPO/contents/$file?ref=$branch" --jq .sha 2> /dev/null); then
    put+=(-f "sha=$old")
  fi
  gh api "${put[@]}" > /dev/null
  gh pr create --repo "$REPO" --base "$BASE" --head "$branch" \
    --title "bump($id): $version" \
    --body "Opened by the update bot with facts it resolved itself from GitHub and npm. The scan reports on it; it merges on its own only if every check passes and automatic merging is on."
  git checkout -q -- apps
done
