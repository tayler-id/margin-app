#!/bin/bash
# Captures the Margin panel window, and nothing else, into docs/evidence/shots/<name>.png.
# Launches the Debug app against a temp notes folder and opens the panel when needed. Fails
# unless the PNG is exactly the panel's size, so a full-screen capture cannot pass.
set -euo pipefail
cd "$(dirname "$0")/.."

name="${1:-}"
if [[ ! "$name" =~ ^[A-Za-z0-9._-]+$ ]]; then
  echo "usage: make shot NAME=<name>   (letters, digits, dot, dash, underscore)" >&2
  exit 2
fi
app="$PWD/build/DerivedData/Build/Products/Debug/Margin.app"
if [[ ! -x "$app/Contents/MacOS/Margin" ]]; then
  echo "shot: no Debug build at $app; run make build first" >&2
  exit 1
fi

wait_for() {
  local tries=0
  until "$@" > /dev/null 2>&1; do
    tries=$((tries + 1))
    if (( tries > 50 )); then return 1; fi
    sleep 0.1
  done
}

pid=$(pgrep -f "$app/Contents/MacOS/Margin" | head -1 || true)
if [[ -z "$pid" ]]; then
  open -n "$app" --args -MarginNotesRoot "$(mktemp -d -t margin-notes)"
  wait_for pgrep -f "$app/Contents/MacOS/Margin" || { echo "shot: Margin did not start" >&2; exit 1; }
  pid=$(pgrep -f "$app/Contents/MacOS/Margin" | head -1)
fi
if ! swift tools/window-id.swift "$pid" > /dev/null 2>&1; then
  open -a "$app" "margin://toggle"
  wait_for swift tools/window-id.swift "$pid" || { echo "shot: the panel did not open" >&2; exit 1; }
fi

read -r id width height scale < <(swift tools/window-id.swift "$pid")
out="docs/evidence/shots/$name.png"
mkdir -p docs/evidence/shots
screencapture -x -o -l "$id" "$out"

png_width=$(sips -g pixelWidth "$out" | awk '/pixelWidth/ {print $2}')
png_height=$(sips -g pixelHeight "$out" | awk '/pixelHeight/ {print $2}')
if [[ "$png_width" != $((width * scale)) || "$png_height" != $((height * scale)) ]]; then
  echo "shot: $out is ${png_width}x${png_height} px but the panel is ${width}x${height} pt at ${scale}x" >&2
  rm -f "$out"
  exit 1
fi
echo "shot: $out ${png_width}x${png_height} px, panel window $id at ${scale}x"
