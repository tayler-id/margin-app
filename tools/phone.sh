#!/bin/bash
# Builds MarginPhone and runs MarginPhoneTests on an iPhone 17 simulator (M37.2). The simulator boots
# headless, so nothing reaches the Mac's screen, and the log lands in build/phone.log.
#
# Asked to launch the moment the device boots, SpringBoard can refuse with "Busy (Application failed
# preflight checks)", so the device is booted and waited for first, and a refused launch is tried once
# more (M37.3).
set -euo pipefail
cd "$(dirname "$0")/.."
log=build/phone.log
mkdir -p build
xcodegen generate --quiet
device=$(xcrun simctl list devices available | awk -F '[()]' '/^ +iPhone 17 \(/ { print $2; exit }')
if [[ -z "$device" ]]; then
  echo "phone: no iPhone 17 simulator, see xcrun simctl list devices" >&2
  exit 1
fi
xcrun simctl bootstatus "$device" -b > /dev/null
trap 'xcrun simctl shutdown "$device" > /dev/null 2>&1 || true' EXIT
# ONLY=<Class> or ONLY=<Class>/<test> runs those tests alone. A class whose name ends in UITests is
# MarginPhoneUITests'.
only=()
if [[ -n "${ONLY:-}" ]]; then
  bundle=MarginPhoneTests
  [[ "${ONLY%%/*}" == *UITests ]] && bundle=MarginPhoneUITests
  only=("-only-testing:$bundle/$ONLY")
fi
for attempt in 1 2; do
  rm -rf build/phone.xcresult
  if xcodebuild -project Margin.xcodeproj -scheme MarginPhone -destination "id=$device" -derivedDataPath build/DerivedDataPhone -resultBundlePath build/phone.xcresult test ${only[@]+"${only[@]}"} > "$log" 2>&1; then
    # Each test bundle's own count, which follows its suite's last line.
    awk "/Test Suite '.*\\.xctest' (passed|failed)/ { name = \$3; getline; print name \$0 }" "$log"
    exit 0
  fi
  if [[ $attempt -eq 1 ]] && grep -q "failed to launch" "$log" && ! grep -q "XCTAssert" "$log"; then
    echo "phone: the simulator refused to launch the tests, trying once more" >&2
    continue
  fi
  break
done
grep -E "error:|failed|Fail" "$log" | tail -20 >&2
echo "phone: MarginPhone failed, see $log" >&2
exit 1
