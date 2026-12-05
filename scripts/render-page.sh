#!/usr/bin/env bash
# Writes the page that people see at the catalog's address: pages/index.html with the apps and
# their counts filled in from apps/*.json, between the <!-- apps --> and <!-- counts --> markers.
# The page carries no script, so the list is written here, at publish time. The TV never reads it.
# usage: render-page.sh <out.html>   (run from the repository root)
set -euo pipefail
out=${1:?usage: render-page.sh <out.html>}

# The store's own entry is not one of the apps. Reviewed and verified first, then by name.
apps=$(jq -rs '
  def badge: {verified: "Verified", reviewed: "Reviewed"}[.badge] // "Community";
  map(select(.id != "tizenshelf"))
  | sort_by([(.badge == "community"), (.name | ascii_downcase)])
  | "<ul class=\"apps\">",
    (.[] | "  <li class=\"app\">"
      + (if (.icon.url // "" | startswith("https://raw.githubusercontent.com/"))
         then "<img src=\"\(.icon.url | @html)\" width=\"56\" height=\"56\" alt=\"\" loading=\"lazy\" />"
         else "<span class=\"noicon\"></span>" end)
      + "<div><p><span class=\"name\">\(.name | @html)</span>"
      + "<span class=\"version\">\((.source.version // .source.tag // "") | @html)</span></p>"
      + "<p class=\"summary\">\(.summary // "" | @html)</p></div>"
      + "<span class=\"badge \(.badge // "community" | @html)\">\(badge)</span></li>"),
    "</ul>"
' apps/*.json)
counts=$(jq -rs '
  map(select(.id != "tizenshelf")) as $a
  | ($a | map(select(.badge != "community")) | length) as $r
  | "<p class=\"counts\">\($a | length) apps, \($r) of them reviewed by a person.</p>"
' apps/*.json)

# Replace what sits between each pair of markers, markers included.
APPS=$apps COUNTS=$counts awk '
  /<!-- apps -->/ { print ENVIRON["APPS"]; skip = 1; next }
  /<!-- \/apps -->/ { skip = 0; next }
  /<!-- counts -->/ { print ENVIRON["COUNTS"]; skip = 1; next }
  /<!-- \/counts -->/ { skip = 0; next }
  !skip { print }
' pages/index.html > "$out"
grep -q 'class="apps"' "$out"
