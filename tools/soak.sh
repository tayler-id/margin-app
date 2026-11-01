#!/bin/bash
# M10.1: runs SoakUITests for MINUTES (30) from SEED (the time now), runs leaks on Margin once the
# test signals it is done, and writes build/soak/seed-<seed>.log. Puts the panel on screen and
# drives the keyboard, so it runs only when the owner is away.
set -uo pipefail
cd "$(dirname "$0")/.."
seed="${SEED:-$(date +%s)}"
minutes="${MINUTES:-30}"
markers="$(mktemp -d -t margin-soak)"
mkdir -p build/soak
log="build/soak/seed-${seed}.log"
{
  echo "soak seed ${seed}, ${minutes} minutes, started $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "markers ${markers}"
} > "$log"

# Waits for the test's ready marker, finds the Margin running on that notes folder, and runs leaks.
(
  ready="${markers}/margin-soak-${seed}/ready"
  for _ in $(seq 1 $(( (minutes + 15) * 60 ))); do [[ -f "$ready" ]] && break; sleep 1; done
  root="$(head -1 "$ready" 2> /dev/null)"
  pid="$(pgrep -f -- "-MarginNotesRoot ${root}" | head -1)"
  if [[ -z "$root" || -z "$pid" ]]; then
    echo "leaks: no Margin process for '${root}'" >> "$log"
    echo 2 > "${markers}/margin-soak-${seed}/leaks-status"
    exit 0
  fi
  leaks "$pid" > "build/soak/seed-${seed}-leaks.txt" 2>&1
  status=$?
  echo "leaks pid ${pid} exit ${status}" >> "$log"
  grep -E "^Process|leaks for|total leaked" "build/soak/seed-${seed}-leaks.txt" >> "$log"
  echo "$status" > "${markers}/margin-soak-${seed}/leaks-status"
) &

xcodegen generate --quiet
TEST_RUNNER_MARGIN_SOAK_SEED="$seed" TEST_RUNNER_MARGIN_SOAK_MINUTES="$minutes" TEST_RUNNER_MARGIN_SOAK_DIR="$markers" \
  xcodebuild -project Margin.xcodeproj -scheme Margin -destination 'platform=macOS' \
  -derivedDataPath build/DerivedData "MARGIN_GIT_SHA=${MARGIN_GIT_SHA:-$(tools/git-sha.sh)}" -configuration Debug test \
  -only-testing:AppUITests/SoakUITests/testSeededRandomActions > "build/soak/seed-${seed}-xcodebuild.txt" 2>&1
result=$?
grep -E "soak seed|error: -\[|Test Case .*(passed|failed)|Executed [0-9]+ test" "build/soak/seed-${seed}-xcodebuild.txt" >> "$log"
echo "xcodebuild exit ${result}" >> "$log"
wait
cat "$log"
exit "$result"
