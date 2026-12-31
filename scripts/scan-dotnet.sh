#!/usr/bin/env bash
# Reads the .NET code of an unpacked native app, in the jail (jail.sh) with no network and without
# running it, and writes beside each other:
#   OUT.capa.json   what the code can do, as sentences (capa and scripts/dotnet-report.js)
#   OUT.code/       the C# of each file, written back from it by ILSpy, for the reviewer
#   OUT.code.json   its files and lines
#   OUT.code.diff   what changed since the OLD version, when there is one
# A file that a tool cannot read is named as unread; a tool that does not work at all is an error.
#   bash scripts/scan-dotnet.sh OUT NEW [OLD]      (folders of the unpacked versions)
# Needs .NET 10 or later. Both tools are pinned by hash; after a change run scripts/test-scan-dotnet.sh.
set -euo pipefail
CAPA_VERSION=10.0.0
CAPA_SHA256=96cb5115f495024a478b0e9f9f77f9027058155589235fbd4c50e7382055fcca
ILSPY_VERSION=11.3.0.10298
ILSPY_SHA256=5c4ca58e1ce27bcf7fc1b3b73afdf97e40a7132647e59f5d8577c4d0605663c4
: "${RUNNER_TEMP:?}"
out=${1:?the start of the names of the results}
new=$(cd "${2:?the unpacked package}" && pwd)
old=${3:+$(cd "$3" && pwd)}
here=$(cd "$(dirname "$0")" && pwd)
tools="$RUNNER_TEMP/dotnet-tools"
# The longest that one file may take; System.Text.Json, a large one, takes capa 15 seconds.
export LIMIT=180

if [ ! -d "$tools" ]; then
  mkdir -p "$tools.new"
  fetch() { # address, hash, folder
    curl -sSfL --retry 5 --retry-all-errors --retry-delay 5 -o "$tools.new/$3.zip" "$1"
    echo "$2  $tools.new/$3.zip" | sha256sum -c - >&2
    unzip -q "$tools.new/$3.zip" -d "$tools.new/$3"
  }
  fetch "https://github.com/mandiant/capa/releases/download/v$CAPA_VERSION/capa-v$CAPA_VERSION-linux.zip" "$CAPA_SHA256" capa
  fetch "https://api.nuget.org/v3-flatcontainer/ilspycmd.any/$ILSPY_VERSION/ilspycmd.any.$ILSPY_VERSION.nupkg" "$ILSPY_SHA256" ilspy
  mv "$tools.new" "$tools"
fi
export JAIL="$here/jail.sh" CAPA="$tools/capa/capa"
ILSPY=$(find "$tools/ilspy" -name ilspycmd.dll)
export ILSPY
# Runs one tool on one file with no network: its output goes to stdout.
# shellcheck disable=SC2329 # called by the shells of xargs
jailed() { bash "$JAIL" "$LIMIT" unshare --net --map-current-user env DOTNET_gcServer=0 "$@"; }
export -f jailed
jailed "$CAPA" --version > /dev/null || { echo "capa does not run" >&2; exit 1; }
jailed dotnet "$ILSPY" --version > /dev/null || { echo "ILSpy does not run" >&2; exit 1; }

# Reads each .NET file of the folder $1 into $2/N.capa and $2/N.cs, N being its line in $2/files; an
# output that is missing or empty means unread. Several at a time.
read_all() {
  mkdir -p "$2"
  node "$here/native-files.js" "$1" dotnet > "$2/files"
  # shellcheck disable=SC2016 # for the shells of xargs
  awk -v dir="$1" -v to="$2" '{ printf "%s/%s%c%s/%d%c", dir, $0, 0, to, NR, 0 }' "$2/files" |
    xargs -0 -r -n 2 -P "$(nproc)" bash -c '
      jailed "$CAPA" --quiet --json "$0" > "$1.capa" 2> "$1.capa.log" || rm -f "$1.capa"
      jailed dotnet "$ILSPY" "$0" > "$1.cs" 2> "$1.cs.log" || rm -f "$1.cs"
    '
}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
read_all "$new" "$work/new"
if [ -n "$old" ]; then read_all "$old" "$work/old"; fi
CAPA_VERSION=$CAPA_VERSION ILSPY_VERSION=$ILSPY_VERSION \
  node "$here/dotnet-report.js" "$out" "$new" "$work/new" ${old:+"$old" "$work/old"}
