#!/bin/bash
# Builds MarginPhone and runs MarginPhoneTests on an iPhone simulator (M37.2). The simulator boots
# headless, so nothing reaches the Mac's screen, and the log lands in build/phone.log.
set -euo pipefail
cd "$(dirname "$0")/.."
log=build/phone.log
mkdir -p build
xcodegen generate --quiet
if ! xcodebuild -project Margin.xcodeproj -scheme MarginPhone -destination 'platform=iOS Simulator,name=iPhone 17' -derivedDataPath build/DerivedDataPhone test > "$log" 2>&1; then
  grep -E "error:|failed|Fail" "$log" | tail -20 >&2
  echo "phone: MarginPhone failed, see $log" >&2
  exit 1
fi
grep -E "Executed [0-9]+ tests" "$log" | tail -1
