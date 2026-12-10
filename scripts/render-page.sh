#!/usr/bin/env bash
# Writes the page people see at the catalog's address, and counts.json for the readme's badges,
# from the signed files the publish step has just written: the version, when it was signed, and
# how many apps it holds and how many a person reviewed. The TizenShelf site reads the same files,
# so the two always count the same catalog. The page lists no apps (the site's Apps page does) and
# carries no script; the TV never reads it.
# usage: render-page.sh <site>   (run from the repository root; writes <site>/index.html,
# <site>/sitemap.xml and <site>/counts.json)
set -euo pipefail
export LC_ALL=C # English month names
site=${1:?usage: render-page.sh <site>}

# The files as the TV reaches them: timestamp, then the targets list it names, then each entry,
# each checked against the hash the file before gives it. A file that differs stops the run.
meta=$(jq -ec '.signed.meta["targets.json"]' "$site/timestamp.json")
version=$(jq -er '.version' <<< "$meta")
[[ $version =~ ^[0-9]+$ ]] || { echo "render-page: odd targets version: $version" >&2; exit 1; }
targets=$site/$version.targets.json
echo "$(jq -er '.hashes.sha256' <<< "$meta")  $targets" | sha256sum -c --quiet -

entries=$(
  jq -r '.signed.targets | to_entries[] | select(.key != "revocations.json")
    | "\(.value.hashes.sha256) \(.key)"' "$targets" |
    while read -r hash name; do
      echo "$hash  $site/targets/$hash.$name" | sha256sum -c --quiet - >&2 || exit 1
      cat "$site/targets/$hash.$name" || exit 1
    done
)

# As the site and the TV count: the store's own entry is not an app; every badge but Community
# means a person reviewed it.
counts=$(jq -sc '
  map(select(.id != "tizenshelf" and (.badge | IN("verified", "reviewed", "community"))))
  | {apps: length, reviewed: map(select(.badge != "community")) | length}' <<< "$entries")
apps=$(jq -r '.apps' <<< "$counts")
reviewed=$(jq -r '.reviewed' <<< "$counts")

# When Rekor logged the targets list's signature.
logged=$(jq -er '.bundle.verificationMaterial.tlogEntries[0].integratedTime' "$targets")
signed=$(date -u -d "@$logged" '+%-d %b %Y, %H:%M UTC')
iso=$(date -u -d "@$logged" '+%Y-%m-%dT%H:%MZ')
day=$(date -u -d "@$logged" '+%F')

[ "$apps" -eq 1 ] && noun=app || noun=apps
STATUS=$(
  cat << EOF
        <dl
          class="status"
          data-catalog-version="$version"
          data-apps="$apps"
          data-reviewed="$reviewed"
        >
          <div><dt>Version</dt><dd>$version</dd></div>
          <div><dt>Signed</dt><dd><time datetime="$iso">$signed</time></dd></div>
          <div><dt>Apps</dt><dd>$apps $noun, $reviewed reviewed by a person</dd></div>
        </dl>
EOF
)

# Replace what sits between the markers, markers included.
STATUS=$STATUS awk '
  /<!-- status -->/ { print ENVIRON["STATUS"]; skip = 1; next }
  /<!-- \/status -->/ { skip = 0; next }
  !skip { print }
' pages/index.html > "$site/index.html"
grep -q 'data-catalog-version=' "$site/index.html"
jq -n --argjson v "$version" --argjson c "$counts" '$c + {version: $v}' > "$site/counts.json"

# The sitemap names the one page, last changed when the catalog was signed.
cat > "$site/sitemap.xml" << EOF
<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://tizenshelf.github.io/tizenshelf-catalog/</loc><lastmod>$day</lastmod></url>
</urlset>
EOF
