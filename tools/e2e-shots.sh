#!/bin/zsh
# Exports the screenshots the last `make e2e` run kept, each under the name its test gave it, into
# build/e2e-shots/<name>/. A run with no kept screenshot is an error, so a missing shot never reads as done.
set -euo pipefail
cd "$(dirname "$0")/.."
name=${1:?usage: tools/e2e-shots.sh <name>}
out="build/e2e-shots/$name"
[[ -d build/e2e.xcresult ]] || { echo "e2e-shots: no build/e2e.xcresult, run make e2e first" >&2; exit 1 }
rm -rf "$out" && mkdir -p "$out"
xcrun xcresulttool export attachments --path build/e2e.xcresult --output-path "$out" > /dev/null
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
