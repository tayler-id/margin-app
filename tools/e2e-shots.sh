#!/bin/zsh
# Exports the screenshots the last `make e2e` run kept, each under the name its test gave it, into
# build/e2e-shots/<name>/. A run with no kept screenshot is an error, so a missing shot never reads as done.
# make pdf-look passes its own result bundle and folder.
set -euo pipefail
cd "$(dirname "$0")/.."
name=${1:?usage: tools/e2e-shots.sh <name> [result bundle] [folder]}
result=${2:-build/e2e.xcresult}
out="${3:-build/e2e-shots}/$name"
[[ -d $result ]] || { echo "e2e-shots: no $result, run the tests that write it first" >&2; exit 1 }
rm -rf "$out" && mkdir -p "$out"
xcrun xcresulttool export attachments --path "$result" --output-path "$out" > /dev/null
python3 - "$out" <<'PY'
import json, pathlib, re, sys
out = pathlib.Path(sys.argv[1])
kept = 0
for test in json.loads((out / "manifest.json").read_text()):
    for shot in test.get("attachments", []):
        exported = out / shot["exportedFileName"]
        if exported.suffix != ".png":
            continue
        # The suggested name is the test's own name for the shot, then a counter and an id.
        label = re.sub(r"_\d+_[0-9A-F-]{36}\.png$", "", shot.get("suggestedHumanReadableName", exported.name))
        exported.rename(out / f"{label}.png")
        print(out / f"{label}.png")
        kept += 1
if kept == 0:
    sys.exit("e2e-shots: the run kept no screenshot")
PY
