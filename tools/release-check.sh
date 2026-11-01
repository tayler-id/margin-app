#!/bin/bash
# M11.1: passes only when the app at $1 (the Release build by default) verifies with
# codesign --verify --deep --strict, judged by codesign's own exit status, and is signed by a
# Developer ID Application certificate with the hardened runtime and a secure timestamp.
set -uo pipefail
cd "$(dirname "$0")/.."
app="${1:-build/DerivedData/Build/Products/Release/Margin.app}"
codesign --verify --deep --strict "$app"
status=$?
if (( status != 0 )); then echo "release-check: codesign --verify exited ${status} for ${app}" >&2; exit 1; fi
details="$(codesign -dv --verbose=4 "$app" 2>&1)"
grep -q "^Authority=Developer ID Application: " <<< "$details" || { echo "release-check: not signed with a Developer ID Application certificate" >&2; exit 1; }
grep -Eq "flags=0x[0-9a-f]*\(.*runtime.*\)" <<< "$details" || { echo "release-check: the hardened runtime is off" >&2; exit 1; }
grep -q "^Timestamp=" <<< "$details" || { echo "release-check: no secure timestamp" >&2; exit 1; }
echo "release-check: ${app} verifies, Developer ID, hardened runtime, timestamped"
