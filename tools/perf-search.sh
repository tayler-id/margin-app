#!/bin/bash
# Generates the seeded 5,000-note corpus in a temp folder, runs AppPerfTests in the Perf
# configuration against it, and leaves search.json, pattern-search.json, agent-search.json, index-build.json, section-build.json, retrieval.json, base.json, tasks.json and affected.json in build/perf.
set -euo pipefail
cd "$(dirname "$0")/.."

corpus=$(mktemp -d -t margin-corpus)
trap 'rm -rf "$corpus"' EXIT
node tools/corpus.mjs --out "$corpus" > /dev/null
mkdir -p build/perf
rm -f build/perf/search.json build/perf/pattern-search.json build/perf/agent-search.json build/perf/index-build.json build/perf/section-build.json build/perf/retrieval.json build/perf/base.json build/perf/tasks.json build/perf/affected.json
log=build/perf-search.log

xcodegen generate --quiet
if ! TEST_RUNNER_MARGIN_CORPUS="$corpus" TEST_RUNNER_MARGIN_PERF_OUT="$PWD/build/perf" xcodebuild -project Margin.xcodeproj -scheme Margin \
  -destination 'platform=macOS' -derivedDataPath build/DerivedData "MARGIN_GIT_SHA=$(tools/git-sha.sh)" -configuration Perf \
  test -only-testing:AppPerfTests > "$log" 2>&1; then
  grep -E "error|failed" "$log" | tail -20 >&2
  echo "perf-search: AppPerfTests failed, see $log" >&2
  exit 1
fi
for result in search pattern-search agent-search index-build section-build retrieval base tasks affected; do
  if [[ ! -f "build/perf/$result.json" ]]; then
    echo "perf-search: AppPerfTests wrote no $result.json" >&2
    exit 1
  fi
done
