#!/usr/bin/env bash
# Opens one pull request per app entry the bump command changed in the working
# tree, and keeps the update bot's open pull requests current. Environment:
# UPDATE_BOT (the bot's login), UPDATE_BOT_ID (its user id), GH_TOKEN (the update
# App's token), REPO (owner/name), BASE (the default branch).
# Each commit is made through GitHub's contents API, so GitHub signs it as the
# App: the merge gate takes only verified commits, which a pushed commit with a
# borrowed name and email is not.
# - A version that has a pull request already: when the default branch moved
#   since, the branch is made again on top of it with the entry resolved now,
#   so the scan runs again with the tools and the catalog of now. Not when the
#   owner approved its head (his approval is for that commit) or it is marked
#   urgent (urgent.yml wrote to it).
# - A newer version of the same app replaces the older pull request: it is
#   closed with a link to the new one.
# - An app that the default branch no longer lists: its pull request is closed.
# One app's fault stops no other: the script goes on, names the app at its end and fails then.
set -euo pipefail
: "${UPDATE_BOT:?}" "${UPDATE_BOT_ID:?}" "${GH_TOKEN:?}" "${REPO:?}" "${BASE:?}"
# The owner's account (CODEOWNERS) by its number, as in merge.yml.
OWNER_ID=362398322

work=$(mktemp -d)
mapfile -t changed < <(git diff --name-only -- 'apps/*.json')
for file in "${changed[@]}"; do
  git diff -- "$file" > "$work/$(basename "$file").patch"
done
git checkout -q -- apps

remote="https://x-access-token:${GH_TOKEN}@github.com/${REPO}.git"
base_sha=$(gh api "repos/$REPO/git/ref/heads/$BASE" --jq .object.sha)
# The entry files on the default branch: one that is not there was removed, not unreachable.
gh api "repos/$REPO/contents/apps?ref=$base_sha" --jq '.[].name' > "$work/listed"
# The bot's open pull requests: number, branch, head commit and the app id of its title.
gh api --paginate "repos/$REPO/pulls?state=open&base=$BASE&per_page=100" \
  --jq ".[] | select(.user.id == $UPDATE_BOT_ID) |
    \"\(.number) \(.head.ref) \(.head.sha) \(.title | capture(\"^bump\\\\((?<id>[a-z0-9-]+)\\\\): \").id // \"-\")\"" > "$work/open"

# Runs a command for app $1 on its own: when it fails, the app is remembered and the script goes on.
failed=()
for_app() {
  local id=$1 status
  shift
  # Not `( ... ) || `, which would switch set -e off inside.
  set +e
  (set -e; "$@")
  status=$?
  set -e
  [ "$status" -eq 0 ] || failed+=("$id")
}

# Prints the entry file $1 as it is at commit $2.
entry_at() {
  gh api -H "Accept: application/vnd.github.raw" "repos/$REPO/contents/$1?ref=$2"
}

listed() {
  grep -qxF "$1.json" "$work/listed"
}

# This run checks out the commit that started it, which can be older than the default branch:
# the version it found can already be there (merged from an earlier pull request a moment ago).
# A pull request of the bot whose entry is the same as on the default branch changes nothing.
keep_or_close() {
  local number=$1 branch=$2 head=$3 id=$4 proposed on_base why=""
  if [ "$id" != - ]; then
    if listed "$id"; then
      proposed=$(entry_at "apps/$id.json" "$head")
      on_base=$(entry_at "apps/$id.json" "$base_sha")
      [ "$proposed" != "$on_base" ] || why="$BASE has this version already."
    else
      why="$BASE does not list this app any more."
    fi
    if [ -n "$why" ]; then
      gh pr close "$number" --repo "$REPO" --delete-branch --comment "$why" >&2
      return
    fi
  fi
  echo "$number $branch $head $id" >> "$work/open-left"
}
: > "$work/open-left"
while read -r number branch head id; do
  for_app "$id" keep_or_close "$number" "$branch" "$head" "$id"
done < "$work/open"
mv "$work/open-left" "$work/open"

# Commits the entry file to the branch, which starts at the default branch's head. A fresh branch
# is made under another name first and then moved, so the pull request never shows an empty diff.
commit_entry() {
  local id=$1 file=$2 branch=$3 version=$4 fresh="bump-new/$1"
  gh api "repos/$REPO/git/refs/heads/$fresh" -X DELETE > /dev/null 2>&1 || true
  gh api "repos/$REPO/git/refs" -f "ref=refs/heads/$fresh" -f "sha=$base_sha" > /dev/null
  gh api -X PUT "repos/$REPO/contents/$file" -f "branch=$fresh" \
    -f "message=bump($id): $version

Resolved from GitHub and npm by the update bot." -f "content=$(base64 -w0 "$file")" \
    -f "sha=$(gh api "repos/$REPO/contents/$file?ref=$fresh" --jq .sha)" > /dev/null
  local head
  head=$(gh api "repos/$REPO/git/ref/heads/$fresh" --jq .object.sha)
  if git ls-remote --exit-code --heads "$remote" "$branch" > /dev/null 2>&1; then
    gh api -X PATCH "repos/$REPO/git/refs/heads/$branch" -f "sha=$head" -F force=true > /dev/null
  else
    gh api "repos/$REPO/git/refs" -f "ref=refs/heads/$branch" -f "sha=$head" > /dev/null
  fi
  gh api "repos/$REPO/git/refs/heads/$fresh" -X DELETE > /dev/null
}

# Whether the owner's approval is on the pull request's head commit.
approved() {
  gh api --paginate "repos/$REPO/pulls/$1/reviews" \
    --jq ".[] | select(.user.id == $OWNER_ID and .state == \"APPROVED\" and .commit_id == \"$2\") | .id" | grep -q .
}

offer() {
  local id=$1 file="apps/$1.json" version on_base branch number="" head old old_head
  if ! listed "$id"; then
    echo "$BASE does not list $id any more."
    return
  fi
  git apply "$work/$id.json.patch"
  version=$(jq -r '.source.tag // .source.version' "$file")
  on_base=$(entry_at "$file" "$base_sha")
  if [ "$on_base" = "$(cat "$file")" ]; then
    echo "$BASE has $id $version already."
    return
  fi
  branch="bump/${id}-$(printf '%s' "$version" | tr -c 'A-Za-z0-9._-' '-')"
  read -r number _ head _ < <(awk -v b="$branch" '$2 == b' "$work/open") || true
  if [ -n "${number:-}" ]; then
    if [ "$(gh api "repos/$REPO/compare/$base_sha...$head" --jq .behind_by)" = 0 ]; then
      echo "#$number ($branch) is current."
    elif gh api "repos/$REPO/issues/$number/labels" --jq '.[].name' | grep -qx urgent; then
      echo "#$number ($branch) is marked urgent: left as it is."
    elif approved "$number" "$head"; then
      echo "#$number ($branch) is approved by the owner: left as it is."
    else
      commit_entry "$id" "$file" "$branch" "$version"
      echo "#$number ($branch) made again on $BASE; the scan runs again."
    fi
  elif git ls-remote --exit-code --heads "$remote" "$branch" > /dev/null 2>&1; then
    echo "$branch exists already, with no open pull request."
  else
    commit_entry "$id" "$file" "$branch" "$version"
    number=$(gh pr create --repo "$REPO" --base "$BASE" --head "$branch" \
      --title "bump($id): $version" \
      --body "Opened by the update bot with facts it resolved itself from GitHub and npm. The scan reports on it; it merges on its own only if every check passes and automatic merging is on." |
      sed 's|.*/||')
  fi
  # The older versions of this app that the bot proposed: this one replaces them, unless the
  # owner approved one (it merges, and this one is made again on top).
  if [ -n "${number:-}" ]; then
    awk -v id="$id" -v b="$branch" '$4 == id && $2 != b { print $1, $3 }' "$work/open" |
      while read -r old old_head; do
        approved "$old" "$old_head" ||
          gh pr close "$old" --repo "$REPO" --comment "Replaced by #$number, a newer version of the same app."
      done
  fi
}

[ "${#changed[@]}" -gt 0 ] || echo "Every listed app is already on its newest version."
for file in "${changed[@]}"; do
  id=$(basename "$file" .json)
  for_app "$id" offer "$id"
  git checkout -q -- apps
done

if [ "${#failed[@]}" -gt 0 ]; then
  echo "::error::No update could be offered for: ${failed[*]}"
  exit 1
fi
