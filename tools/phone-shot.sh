#!/bin/bash
# A picture of the iPhone app (M37.3): boots an iPhone 17 simulator headless, installs the Debug build,
# copies tools/shot-notes into the app's own folder, opens it there, and saves the screen to
# docs/evidence/shots/<name>.png. Nothing reaches the Mac's screen. The second argument is light or
# dark, a third names a note to open, by its path in tools/shot-notes (M37.4), and a fourth that is not
# empty opens the settings (M37.6).
set -euo pipefail
cd "$(dirname "$0")/.."
name=${1:?usage: tools/phone-shot.sh <name> [light|dark]}
appearance=${2:-light}
note=${3:-}
settings=${4:-}
device=$(xcrun simctl list devices available | awk -F '[()]' '/^ +iPhone 17 \(/ { print $2; exit }')
[[ -n "$device" ]] || { echo "phone-shot: no iPhone 17 simulator" >&2; exit 1; }
xcodegen generate --quiet
xcodebuild -project Margin.xcodeproj -scheme MarginPhone -destination "id=$device" -derivedDataPath build/DerivedDataPhone build > build/phone-shot.log 2>&1
app=build/DerivedDataPhone/Build/Products/Debug-iphonesimulator/MarginPhone.app
[[ -d "$app" ]] || { echo "phone-shot: no built app at $app" >&2; exit 1; }
xcrun simctl bootstatus "$device" -b > /dev/null
trap 'xcrun simctl shutdown "$device" > /dev/null 2>&1 || true' EXIT
xcrun simctl ui "$device" appearance "$appearance"
xcrun simctl install "$device" "$app"
container=$(xcrun simctl get_app_container "$device" com.tayler.margin.phone data)
rm -rf "$container/Documents/Notes"
mkdir -p "$container/Documents"
cp -R tools/shot-notes "$container/Documents/Notes"
xcrun simctl terminate "$device" com.tayler.margin.phone > /dev/null 2>&1 || true
arguments=(-MarginPhoneNotesRoot "$container/Documents/Notes")
[[ -n "$note" ]] && arguments+=(-MarginPhoneOpenNote "$note")
[[ -n "$settings" ]] && arguments+=(-MarginPhoneOpenSettings YES)
xcrun simctl launch "$device" com.tayler.margin.phone "${arguments[@]}" > /dev/null
# The list draws after the index is built, and a note after the page loads, both well inside this.
sleep 5
mkdir -p docs/evidence/shots
xcrun simctl io "$device" screenshot "docs/evidence/shots/$name.png" > /dev/null
echo "docs/evidence/shots/$name.png"
