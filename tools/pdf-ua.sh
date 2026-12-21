#!/bin/bash
# M24.597: writes each note in tools/pdf-ua-notes/ as a Tagged PDF into build/pdf-ua/, through
# PDFUAPageTests, which opens them on the built editor page in a web view that is in no window, and
# runs veraPDF's PDF/UA-1 profile over them. It passes at zero failed rules. Outside make check,
# since veraPDF and its Java runtime are downloads in build/tools/.
set -euo pipefail
cd "$(dirname "$0")/.."

out="$PWD/build/pdf-ua"
log=build/pdf-ua.log
fail() { echo "pdf-ua: $1" >&2; exit 1; }

tools=$(tools/pdf-ua-tools.sh)
java_home=$(sed -n 's/^JAVA_HOME=//p' <<< "$tools")
verapdf=$(sed -n 's/^VERAPDF=//p' <<< "$tools")
[[ -x "$verapdf" && -x "$java_home/bin/java" ]] || fail "tools/pdf-ua-tools.sh named no veraPDF and Java"

rm -rf "$out"
mkdir -p "$out"
xcodegen generate --quiet
if ! TEST_RUNNER_PDF_UA_OUT="$out" xcodebuild -project Margin.xcodeproj -scheme Margin -destination 'platform=macOS' \
  -derivedDataPath build/DerivedData "MARGIN_GIT_SHA=$(tools/git-sha.sh)" -configuration Debug \
  test -only-testing:AppTests/PDFUAPageTests -test-timeouts-enabled YES -default-test-execution-time-allowance 120 > "$log" 2>&1; then
  grep -E "error:|failed" "$log" | tail -20 >&2 || true
  fail "PDFUAPageTests failed, see $log"
fi

pdfs=()
for note in tools/pdf-ua-notes/*.md; do
  pdf="$out/$(basename "${note%.md}").pdf"
  [[ -s "$pdf" ]] || fail "PDFUAPageTests wrote no $(basename "$pdf") for $note"
  pdfs+=("$pdf")
done

# veraPDF exits 1 when a PDF fails a rule, and the report says which, so its status is read from the report.
status=0
JAVA_HOME="$java_home" "$verapdf" --flavour ua1 --format json "${pdfs[@]}" > "$out/report.json" 2> "$out/verapdf.err" || status=$?
[[ -s "$out/report.json" ]] || fail "veraPDF exited $status and wrote no report, see $out/verapdf.err"
node tools/pdf-ua-report.mjs "$out/report.json" "${pdfs[@]}"
