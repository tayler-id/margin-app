#!/bin/bash
# M11.1: passes only when the app at $1 (the Release build by default) verifies with
# codesign --verify --deep --strict, judged by codesign's own exit status, and is signed by a
# Developer ID Application certificate with the hardened runtime and a secure timestamp.
# M29: the margin helper inside it must pass the same checks and start under that signature.
set -uo pipefail
cd "$(dirname "$0")/.."
app="${1:-build/DerivedData/Build/Products/Release/Margin.app}"
helper="${app}/Contents/Helpers/margin"

signed() {
  local details
  details="$(codesign -dv --verbose=4 "$1" 2>&1)"
  grep -q "^Authority=Developer ID Application: " <<< "$details" || { echo "release-check: $1 is not signed with a Developer ID Application certificate" >&2; exit 1; }
  grep -Eq "flags=0x[0-9a-f]*\(.*runtime.*\)" <<< "$details" || { echo "release-check: the hardened runtime is off for $1" >&2; exit 1; }
  grep -q "^Timestamp=" <<< "$details" || { echo "release-check: $1 has no secure timestamp" >&2; exit 1; }
}

codesign --verify --deep --strict "$app"
status=$?
if (( status != 0 )); then echo "release-check: codesign --verify exited ${status} for ${app}" >&2; exit 1; fi
signed "$app"
tools/icon-check.sh "$app" || exit 1
[[ -x "$helper" ]] || { echo "release-check: no helper at ${helper}" >&2; exit 1; }
signed "$helper"
usage="$("$helper" 2>&1)"
[[ "$usage" == "margin: usage:"* ]] || { echo "release-check: the helper did not start: ${usage}" >&2; exit 1; }
echo "release-check: ${app} and its helper verify, Developer ID, hardened runtime, timestamped"
