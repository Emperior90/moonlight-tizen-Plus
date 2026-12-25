#!/bin/bash
# Packs the app for a Samsung TV: ./pack.sh [folder]. The file isn't signed: the program that installs it does that for its TV.
set -e
folder=$(cd "${1:-$(dirname "$0")}" && pwd)
cd "$(dirname "$0")"
version=$(sed -n 's/.*<widget .* version="\([0-9.]*\)".*/\1/p' config.xml)
grep -q "VERSION = '$version'" web/app.js || { echo "config.xml says $version, web/app.js something else"; exit 1; }
for name in audio control host video video-plain; do [ -f web/$name.wasm ] || { echo "web/$name.wasm is missing: run build.sh first"; exit 1; }; done
out=$folder/Slipstream-$version.wgt
rm -f "$out"
zip -q -X -9 "$out" config.xml icon.png LICENSES.txt
(cd web && zip -q -r -D -X -9 "$out" .)
unzip -l "$out" | tail -1
echo "$out"
