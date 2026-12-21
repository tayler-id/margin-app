#!/bin/bash
# Runs the XCUITests, or one test or one class when ONLY names it. Each test class lives in a file of
# the same name.
# --resolve prints the -only-testing filter and exits without building or running anything.
set -euo pipefail
cd "$(dirname "$0")/.."

tests_dir="${E2E_TESTS_DIR:-AppUITests}"
# The full suite leaves out the 30 minute soak, which `make soak` runs on its own. The filter is
# an array, since xcodebuild must get the two flags as two arguments.
filter=(-only-testing:AppUITests -skip-testing:AppUITests/SoakUITests)
if [[ -n "${ONLY:-}" && -f "$tests_dir/${ONLY}.swift" ]]; then
  filter=("-only-testing:AppUITests/${ONLY}")
elif [[ -n "${ONLY:-}" ]]; then
  files=()
  while IFS= read -r file; do files+=("$file"); done < <(grep -lF "func ${ONLY}(" "$tests_dir"/*.swift || true)
  if (( ${#files[@]} == 0 )); then
    echo "e2e: no test named ${ONLY}" >&2
    exit 2
  fi
  if (( ${#files[@]} > 1 )); then
    echo "e2e: ${ONLY} is defined in ${#files[@]} files" >&2
    exit 2
  fi
  filter=("-only-testing:AppUITests/$(basename "${files[0]}" .swift)/${ONLY}")
fi
if [[ "${1:-}" == "--resolve" ]]; then
  echo "${filter[*]}"
  exit 0
fi

source tools/installed-margin.sh
refuse_under_security_prompt
quit_installed_margin
trap reopen_installed_margin EXIT

rm -rf build/e2e.xcresult
xcodegen generate --quiet
run_unless_security_prompt xcodebuild -project Margin.xcodeproj -scheme Margin -destination 'platform=macOS' \
  -derivedDataPath build/DerivedData "MARGIN_GIT_SHA=${MARGIN_GIT_SHA:?}" \
  -resultBundlePath build/e2e.xcresult -configuration Debug test "${filter[@]}"
