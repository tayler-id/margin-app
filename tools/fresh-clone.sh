#!/bin/bash
# M10.3: clones HEAD into a temp folder and runs make bootstrap check e2e perf there, writing
# build/fresh-clone.log here. bootstrap fetches npm packages from the lockfile and Playwright's
# WebKit, and e2e and perf put the panel on screen, so this runs only with the owner's yes and
# while they are away. Commits stay local: the clone is made from this folder, with no remote.
# TARGETS picks fewer targets, such as "bootstrap check" while the owner is at the Mac, and LOG
# names the log. Playwright's WebKit downloads into the clone, not the shared cache.
set -uo pipefail
cd "$(dirname "$0")/.."
here="$PWD"
clone="$(mktemp -d -t margin-clone)/margin"
log="$here/${LOG:-build/fresh-clone.log}"
mkdir -p build
{
  echo "fresh clone of $(git rev-parse --short HEAD) into ${clone}, $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  git clone --quiet --no-hardlinks "$here" "$clone" && echo "cloned"
} > "$log" 2>&1
cd "$clone" || exit 1
git remote remove origin
export PLAYWRIGHT_BROWSERS_PATH="$clone/web/.playwright-browsers"
for target in ${TARGETS:-bootstrap check e2e perf}; do
  if [[ "$target" == perf ]]; then
    # Nine minutes of e2e heat the Mac. Measured straight after them, keystroke handling read 9 ms
    # p95 twice, and 5 to 6 ms on the same code without them (docs/evidence/M10.3.log). The
    # budget stays at 8 ms, and the perf probes start once the Mac has cooled.
    echo "== waiting ${COOL:-180} s for the Mac to cool after e2e" >> "$log"
    sleep "${COOL:-180}"
  fi
  echo "== make ${target}" >> "$log"
  start=$(date +%s)
  if make "$target" >> "$log" 2>&1; then
    echo "== make ${target} passed in $(( $(date +%s) - start )) s" >> "$log"
  else
    echo "== make ${target} FAILED after $(( $(date +%s) - start )) s" >> "$log"
    tail -5 "$log"
    exit 1
  fi
done
echo "all of ${TARGETS:-bootstrap check e2e perf} passed in the fresh clone" >> "$log"
tail -5 "$log"
