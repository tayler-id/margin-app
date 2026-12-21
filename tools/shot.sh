#!/bin/bash
# Captures the Margin panel window, and nothing else, into docs/evidence/shots/<name>.png.
# Starts its own Debug instance against a copy of tools/shot-notes/ with fixed relative ages,
# opens the panel at launch, and quits that instance afterwards, so it never captures or leaves
# behind another Margin. Fails unless the PNG is exactly the panel's size, so a full-screen
# capture cannot pass. APPEARANCE=dark captures the dark appearance. EMPTY=1 runs against an empty
# folder, FOLDER=<name> against a copy of tools/shot-folders/<name>/ instead of tools/shot-notes/,
# SEARCH=<text> types into the search field, MARKS=1 turns hidden syntax off, and WITHOUTMARKS=1 turns
# Edit Without Marks on. DATABASE=<file.sql>
# builds a SQLite file from that seed in the shot's folder and adds it as the connection "probe",
# and QUERY=<text> runs the SQL block that holds the text against it. WRITES=1 lets that connection
# write, so a write shows its sheet where it would otherwise be refused. CARET=<text> puts the caret
# after the first place the note holds the text. AI=<reply> turns AI on with a stand-in that answers
# every run with that text, so nothing is sent anywhere. UPDATE=<version> shows the title bar's
# Update to button for that version, as if Sparkle had offered it, and checks nothing. MEANING=1
# turns Find by meaning on, so the Related list shows under the note list. AUDIO=<path> transcribes
# that recording into the open note in English, so the shot shows the transcript proposal.
set -euo pipefail
cd "$(dirname "$0")/.."

name="${1:-}"
if [[ ! "$name" =~ ^[A-Za-z0-9._-]+$ ]]; then
  echo "usage: make shot NAME=<name> [APPEARANCE=light|dark] [MODE=edit|split|preview] [NOTE=<path in tools/shot-notes>] [FIND=<query>] [COMMAND=<editor command>] [EMPTY=1] [SEARCH=<text>]" >&2
  exit 2
fi
appearance="${APPEARANCE:-light}"
if [[ "$appearance" != light && "$appearance" != dark ]]; then
  echo "shot: APPEARANCE must be light or dark, not $appearance" >&2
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

notes="$(mktemp -d -t margin-notes)"
stamp() { touch -t "$(date -v-"$2"M +%Y%m%d%H%M.%S)" "$notes/$1"; }
if [[ -n "${FOLDER:-}" ]]; then
  [[ "$FOLDER" =~ ^[A-Za-z0-9._-]+$ && -d "tools/shot-folders/$FOLDER" ]] || { echo "shot: no folder tools/shot-folders/$FOLDER" >&2; exit 2; }
  cp -R "tools/shot-folders/$FOLDER/." "$notes/"
  # Every copy starts half an hour old, so the note NOTE names is the newest.
  find "$notes" -type f -exec touch -t "$(date -v-30M +%Y%m%d%H%M.%S)" {} +
elif [[ -z "${EMPTY:-}" ]]; then
  cp -R tools/shot-notes/. "$notes/"
  stamp "Groceries.md" 4
  stamp "Journal/2026-10-26.md" 95
  stamp "Projects/Margin/Launch plan.md" 300
  stamp "Ideas.md" 1500
  stamp "Reading list.md" 4400
  stamp "Recipes/Café au lait.md" 12000
  stamp "Showcase.md" 90000
fi
# NOTE=<path> makes that note the newest, so the panel opens on it.
if [[ -n "${NOTE:-}" ]]; then
  [[ -f "$notes/$NOTE" ]] || { echo "shot: no note $NOTE in the shot's folder" >&2; exit 2; }
  stamp "$NOTE" 1
fi

mode="${MODE:-edit}"
if [[ "$mode" != edit && "$mode" != split && "$mode" != preview ]]; then
  echo "shot: MODE must be edit, split or preview, not $mode" >&2
  exit 2
fi
# FIND=<query> opens the find bar with that query.
# macOS bash 3.2 calls an empty array unbound under set -u, so it expands through ${find[@]+...}.
find=()
[[ -n "${FIND:-}" ]] && find=(-MarginFind "$FIND")
# COMMAND=<name> runs an editor command once the panel is open, such as outline.
[[ -n "${COMMAND:-}" ]] && find+=(-MarginCommand "$COMMAND")
[[ -n "${CARET:-}" ]] && find+=(-MarginCaret "$CARET")
[[ -n "${SEARCH:-}" ]] && find+=(-MarginSearch "$SEARCH")
[[ -n "${MARKS:-}" ]] && find+=(-MarginShowMarks)
[[ -n "${WITHOUTMARKS:-}" ]] && find+=(-MarginWithoutMarks)
if [[ -n "${DATABASE:-}" ]]; then
  [[ -f "$notes/$DATABASE" ]] || { echo "shot: no seed $DATABASE in the shot's folder" >&2; exit 2; }
  /usr/bin/sqlite3 "$notes/.probe.sqlite" < "$notes/$DATABASE"
  rm "$notes/$DATABASE"
  find+=(-MarginDatabase "$notes/.probe.sqlite")
fi
[[ -n "${QUERY:-}" ]] && find+=(-MarginRunQuery "$QUERY")
[[ -n "${WRITES:-}" ]] && find+=(-MarginDatabaseWrites)
# WIDTH=<pt> opens the panel at that width, no narrower than its 480-point minimum.
[[ -n "${WIDTH:-}" ]] && find+=(-MarginPanelWidth "$WIDTH")
[[ -n "${AI:-}" ]] && find+=(-MarginAIReply "$AI")
[[ -n "${UPDATE:-}" ]] && find+=(-MarginUpdateOffer "$UPDATE")
[[ -n "${MEANING:-}" ]] && find+=(-MarginFindByMeaning)
# AUDIO=<path> transcribes that recording into the open note in English, so the shot shows its proposal (M41.8).
[[ -n "${AUDIO:-}" ]] && find+=(-MarginTranscribe "$(cd "$(dirname "$AUDIO")" && pwd)/$(basename "$AUDIO")")
"$app/Contents/MacOS/Margin" -MarginNotesRoot "$notes" -MarginShowPanel -MarginAppearance "$appearance" -MarginMode "$mode" ${find[@]+"${find[@]}"} > /dev/null 2>&1 &
pid=$!
trap 'kill "$pid" 2> /dev/null || true; rm -rf "$notes"' EXIT
wait_for swift tools/window-id.swift "$pid" || { echo "shot: the panel did not open" >&2; exit 1; }
# The list's snippets and the editor's first paint land a few frames after the window appears.
sleep 1
# A transcript lands once SpeechTranscriber has read the whole recording.
[[ -n "${AUDIO:-}" ]] && sleep 8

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
echo "shot: $out ${png_width}x${png_height} px, panel window $id at ${scale}x, $appearance"
