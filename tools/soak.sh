#!/bin/bash
# M10.1: runs SoakUITests for MINUTES (30) from SEED (the time now), runs leaks on Margin once the
# test signals it is done, and writes build/soak/seed-<seed>.log. Puts the panel on screen and
# drives the keyboard, so it runs only when the owner is away.
#
# leaks also runs on an idle launch of the same build first. tools/leaks-verdict.mjs passes the
# soak only when it leaks nothing beyond the LinkServices connections that the idle launch, and
# every AppKit app on macOS 26.5.1, leaks too.
set -uo pipefail
cd "$(dirname "$0")/.."
seed="${SEED:-$(date +%s)}"
minutes="${MINUTES:-30}"
# The UI test runner is sandboxed, so the test writes its markers in its own temp folder.
markers="${HOME}/Library/Containers/com.tayler.AppUITests.xctrunner/Data/tmp/margin-soak-${seed}"
rm -rf "$markers"
mkdir -p build/soak
log="build/soak/seed-${seed}.log"
idle_report="build/soak/seed-${seed}-idle-leaks.txt"
soak_report="build/soak/seed-${seed}-leaks.txt"
xcode=(-project Margin.xcodeproj -scheme Margin -destination 'platform=macOS' -derivedDataPath build/DerivedData
  "MARGIN_GIT_SHA=${MARGIN_GIT_SHA:-$(tools/git-sha.sh)}" -configuration Debug)
{
  echo "soak seed ${seed}, ${minutes} minutes, started $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "markers ${markers}"
} > "$log"

source tools/installed-margin.sh
refuse_under_security_prompt
quit_installed_margin
trap reopen_installed_margin EXIT

xcodegen generate --quiet
xcodebuild "${xcode[@]}" build-for-testing > "build/soak/seed-${seed}-build.txt" 2>&1
built=$?
echo "build-for-testing exit ${built}" >> "$log"
if (( built != 0 )); then
  cat "$log"
  exit "$built"
fi

# Margin with no actions, against its own empty notes folder. It shows only its status item.
idle_root="$(mktemp -d -t margin-soak-idle)"
build/DerivedData/Build/Products/Debug/Margin.app/Contents/MacOS/Margin -MarginNotesRoot "$idle_root" > /dev/null 2>&1 &
idle_pid=$!
sleep 12
leaks "$idle_pid" > "$idle_report" 2>&1
echo "idle leaks pid ${idle_pid} exit $?" >> "$log"
kill "$idle_pid"
wait "$idle_pid" 2> /dev/null
rm -rf "$idle_root"

# Waits for the test's ready marker, finds the Margin running on that notes folder, and runs leaks.
(
  ready="${markers}/ready"
  for _ in $(seq 1 $(( (minutes + 15) * 60 ))); do [[ -f "$ready" ]] && break; sleep 1; done
  root="$(head -1 "$ready" 2> /dev/null)"
  pid="$(pgrep -f -- "-MarginNotesRoot ${root}" | head -1)"
  if [[ -z "$root" || -z "$pid" ]]; then
    echo "leaks: no Margin process for '${root}'" >> "$log"
    echo 2 > "${markers}/leaks-status"
    exit 0
  fi
  leaks "$pid" > "$soak_report" 2>&1
  echo "leaks pid ${pid} exit $?" >> "$log"
  grep -E "^Process [0-9]+: [0-9]+ leaks" "$soak_report" >> "$log"
  node tools/leaks-verdict.mjs "$soak_report" "$idle_report" >> "$log" 2>&1
  echo "$?" > "${markers}/leaks-status"
) &
waiter=$!

TEST_RUNNER_MARGIN_SOAK_SEED="$seed" TEST_RUNNER_MARGIN_SOAK_MINUTES="$minutes" \
  run_unless_security_prompt xcodebuild "${xcode[@]}" test-without-building \
  -only-testing:AppUITests/SoakUITests/testSeededRandomActions > "build/soak/seed-${seed}-xcodebuild.txt" 2>&1
result=$?
grep -E "soak seed|error: -\[|Test Case .*(passed|failed)|Executed [0-9]+ test" "build/soak/seed-${seed}-xcodebuild.txt" >> "$log"
echo "xcodebuild exit ${result}" >> "$log"
# A test that failed before its ready marker leaves the waiter polling, so stop it.
kill "$waiter" 2> /dev/null
wait "$waiter" 2> /dev/null
cat "$log"
exit "$result"
