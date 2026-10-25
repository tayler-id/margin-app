#!/bin/bash
# Runs the XCUITests, or one test when ONLY names it. Each test class lives in a file of the same name.
set -euo pipefail
cd "$(dirname "$0")/.."

filter="-only-testing:AppUITests"
if [[ -n "${ONLY:-}" ]]; then
  file=$(grep -l "func ${ONLY}(" AppUITests/*.swift || true)
  if [[ -z "$file" ]]; then
    echo "e2e: no test named ${ONLY} in AppUITests/" >&2
    exit 2
  fi
  filter="-only-testing:AppUITests/$(basename "$file" .swift)/${ONLY}"
fi

rm -rf build/e2e.xcresult
xcodegen generate --quiet
xcodebuild -project Margin.xcodeproj -scheme Margin -destination 'platform=macOS' \
  -derivedDataPath build/DerivedData "MARGIN_GIT_SHA=${MARGIN_GIT_SHA:?}" \
  -resultBundlePath build/e2e.xcresult -configuration Debug test "$filter"
