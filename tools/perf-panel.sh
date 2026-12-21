#!/bin/bash
# Builds the Perf configuration (Release optimization plus the PERF_PROBES probes) and runs the
# panel open probe: 5 warm-up opens through the status item, then 50 measured, written to
# build/perf/panel-open.json.
set -euo pipefail
cd "$(dirname "$0")/.."

mkdir -p build/perf
log=build/perf-panel-build.log
out="$PWD/build/perf/panel-open.json"
app=build/DerivedData/Build/Products/Perf/Margin.app
rm -f "$out"

xcodegen generate --quiet
if ! xcodebuild -project Margin.xcodeproj -scheme Margin -destination 'platform=macOS' -derivedDataPath build/DerivedData \
  "MARGIN_GIT_SHA=$(tools/git-sha.sh)" -configuration Perf build > "$log" 2>&1; then
  tail -20 "$log" >&2
  echo "perf-panel: the Perf build failed, see $log" >&2
  exit 1
fi

"$app/Contents/MacOS/Margin" -MarginPanelProbe "$out" -MarginNotesRoot "$(mktemp -d -t margin-notes)" &
pid=$!
for _ in $(seq 1 1200); do
  kill -0 "$pid" 2> /dev/null || break
  sleep 0.1
done
if kill -0 "$pid" 2> /dev/null; then
  kill "$pid"
  echo "perf-panel: the probe did not finish in 120 s" >&2
  exit 1
fi
if ! wait "$pid"; then
  echo "perf-panel: the probe failed; /usr/bin/log show --last 5m --predicate 'subsystem == \"com.tayler.margin\"' has the reason" >&2
  exit 1
fi
if [[ ! -f "$out" ]]; then
  echo "perf-panel: the probe wrote no result" >&2
  exit 1
fi
cat "$out"
