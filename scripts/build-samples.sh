#!/usr/bin/env bash
# Compiles the small sources that the tests of the native scan read: each NAME.cs to OUT/NAME.dll with
# the C# compiler of the .NET SDK, each NAME.c to OUT/NAME.o, ARM code as a TV has it, with clang.
# Nothing here is ever run. CSC and DOTNET_REF name another csc.dll and folder of reference assemblies.
#   bash scripts/build-samples.sh OUT SOURCE...
set -euo pipefail
out=${1:?a folder}
shift
mkdir -p "$out"
sdk=$(dotnet --list-sdks 2> /dev/null | tail -n 1 | sed 's/^\([^ ]*\) \[\(.*\)\]$/\2\/\1/')
CSC=${CSC:-$sdk/Roslyn/bincore/csc.dll}
DOTNET_REF=${DOTNET_REF:-$(find "$sdk/../../packs/Microsoft.NETCore.App.Ref" -path '*/ref/net*' -name System.Runtime.dll | tail -n 1 | xargs -r dirname)}
references=()
for file in "$DOTNET_REF"/*.dll; do references+=("-r:$file"); done
for source; do
  name=$(basename "$source")
  case "$source" in
    *.cs) dotnet "$CSC" -nologo -deterministic -nostdlib "${references[@]}" -out:"$out/${name%.cs}.dll" "$source" ;;
    *.c) clang --target=armv7-linux-gnueabi -O1 -fPIC -c -o "$out/${name%.c}.o" "$source" ;;
  esac
done
