#!/bin/bash
# M12.1: where the memory probe's footprint goes. Runs the Perf build the way tools/perf-app.sh
# measures memory (the 5,000-note corpus indexed, a 1 MB note open, 80 s settled), then writes
# footprint's categories, vmmap's summary and heap's largest classes for Margin and for the
# WebContent process it names, into build/memory/<label>/. Margin shows only its status item.
# Usage: tools/memory-breakdown.sh <label> [extra Margin arguments...]
set -euo pipefail
cd "$(dirname "$0")/.."
NODE="${NODE:-$HOME/.local/node/bin/node}"
label="${1:?usage: tools/memory-breakdown.sh <label> [Margin arguments...]}"
shift
out="build/memory/$label"
rm -rf "$out"
mkdir -p "$out"
app="$PWD/build/DerivedData/Build/Products/Perf/Margin.app/Contents/MacOS/Margin"

xcodegen generate --quiet
if ! xcodebuild -project Margin.xcodeproj -scheme Margin -destination 'platform=macOS' -derivedDataPath build/DerivedData \
  "MARGIN_GIT_SHA=$(tools/git-sha.sh)" -configuration Perf build > "$out/build.log" 2>&1; then
  tail -20 "$out/build.log" >&2
  echo "memory-breakdown: the Perf build failed, see $out/build.log" >&2
  exit 1
fi

corpus="$("$NODE" tools/corpus.mjs | tail -1)"
"$NODE" -e '
  const fs = require("fs");
  let text = "";
  for (let i = 0; text.length < 1024 * 1024; i += 1) text += `Line ${i} of a one megabyte note, plain words and a few more.\n`;
  fs.writeFileSync(`${process.argv[1]}/Megabyte.md`, text);' "$corpus"
"$app" -MarginNotesRoot "$corpus" -MarginOpen "Megabyte.md" -MarginWebPID "$PWD/$out/webpid.txt" "$@" &
pid=$!
trap 'kill "$pid" 2> /dev/null || true; rm -rf "$corpus"' EXIT
sleep 80
webcontent="$(cat "$out/webpid.txt" 2> /dev/null || true)"
[[ "$webcontent" =~ ^[1-9][0-9]*$ ]] || { echo "memory-breakdown: Margin did not report its WebContent process id" >&2; exit 1; }

footprint -p "$pid" > "$out/margin-footprint.txt" 2>&1 || true
vmmap --summary "$pid" > "$out/margin-vmmap.txt" 2>&1 || true
heap -s "$pid" > "$out/margin-heap.txt" 2>&1 || true
footprint -p "$webcontent" > "$out/webcontent-footprint.txt" 2>&1 || true
vmmap --summary "$webcontent" > "$out/webcontent-vmmap.txt" 2>&1 || true
grep -h 'Footprint:' "$out"/*-footprint.txt
