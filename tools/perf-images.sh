#!/bin/bash
# M12b.10: the footprint of Margin and its WebContent with a note of ten images on screen, in a
# Perf build. Each image is 8000 by 100 pixels, 3.2 MB decoded, and six or seven fit in the panel.
# BASELINE=1 opens the same note without its images. Puts the panel on screen, sends no input,
# and quits only the instance it started. The window lands in build/perf/images.png.
set -uo pipefail
cd "$(dirname "$0")/.."
app=build/DerivedData/Build/Products/Perf/Margin.app/Contents/MacOS/Margin
[[ -x "$app" ]] || { echo "perf-images: no Perf build, run make perf-panel first" >&2; exit 1; }
notes="$(mktemp -d -t margin-notes)"
mkdir -p build/perf "$notes/attachments"
python3 - "$notes" ${BASELINE:+baseline} <<'PY'
import struct, sys, zlib
notes = sys.argv[1]
width, height = 8000, 100
def chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
for n in range(10):
    rows = b"".join(b"\0" + b"".join(bytes(((x + y + n) % 256, x % 256, y % 256)) for x in range(width)) for y in range(height))
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows, 1)) + chunk(b"IEND", b"")
    open(f"{notes}/attachments/{n}.png", "wb").write(png)
open(f"{notes}/Images.md", "w").write("".join(f"line {n}\n" if len(sys.argv) > 2 else f"![{n}](attachments/{n}.png)\n" for n in range(10)))
PY
webpid="$PWD/build/perf/images-webpid.txt"
rm -f "$webpid"
"$app" -MarginNotesRoot "$notes" -MarginOpen Images.md -MarginShowPanel -MarginWebPID "$webpid" > /dev/null 2>&1 &
pid=$!
trap 'kill "$pid" 2> /dev/null; rm -rf "$notes"' EXIT
for _ in $(seq 1 100); do [[ -s "$webpid" ]] && break; sleep 0.1; done
[[ -s "$webpid" ]] || { echo "perf-images: no WebContent pid" >&2; exit 1; }
sleep 8
footprint_mb() { footprint -p "$1" 2> /dev/null | awk '/Footprint:/ { for (i = 1; i <= NF; i++) if ($i == "Footprint:") { v = $(i + 1); u = $(i + 2); if (u == "KB") v /= 1024; if (u == "GB") v *= 1024; print v; exit } }'; }
read -r id _ < <(swift tools/window-id.swift "$pid")
screencapture -x -o -l "$id" build/perf/images.png
margin="$(footprint_mb "$pid")"
web="$(footprint_mb "$(cat "$webpid")")"
[[ -n "$margin" && -n "$web" ]] || { echo "perf-images: no footprint for Margin or WebContent" >&2; exit 1; }
echo "perf-images: $(python3 -c "print(round($margin + $web, 1))") MB ${BASELINE:+without images}, Margin ${margin} MB, WebContent ${web} MB"
