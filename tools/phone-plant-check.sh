#!/bin/bash
# The check a phone plant runs (M37.3). It is red, exit 2, only when a test's assertion failed, and
# green, exit 0, otherwise, so a build that breaks or a simulator that will not launch reads as the
# plant not caught, never as a pass for it.
cd "$(dirname "$0")/.."
make phone > /dev/null 2>&1
if grep -q "XCTAssert" build/phone.log; then
  grep -E "XCTAssert" build/phone.log | sed "s/^.*PhoneTests\///" | head -3
  exit 2
fi
echo "phone-plant-check: no assertion failed"
exit 0
