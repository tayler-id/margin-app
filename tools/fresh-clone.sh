#!/bin/bash
# M10.3: clones HEAD into a temp folder and runs make bootstrap check e2e perf there, writing
# build/fresh-clone.log here. bootstrap fetches npm packages from the lockfile and Playwright's
# WebKit, and e2e and perf put the panel on screen, so this runs only with the owner's yes and
# while they are away. Commits stay local: the clone is made from this folder, with no remote.
set -uo pipefail
cd "$(dirname "$0")/.."
here="$PWD"
clone="$(mktemp -d -t margin-clone)/margin"
log="$here/build/fresh-clone.log"
mkdir -p build
{
  echo "fresh clone of $(git rev-parse --short HEAD) into ${clone}, $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  git clone --quiet --no-hardlinks "$here" "$clone" && echo "cloned"
} > "$log" 2>&1
cd "$clone" || exit 1
git remote remove origin
for target in bootstrap check e2e perf; do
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
echo "all four targets passed in the fresh clone" >> "$log"
tail -5 "$log"
