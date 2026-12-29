#!/bin/bash
# M39.30: passes only when the app at $1 names an icon and holds it, as an icns and in the compiled
# asset catalog macOS 26 draws from. 0.1.11 shipped with neither, and the Dock drew a blank grid.
# tools/icon-check.sh <app>
set -uo pipefail
app="${1:-}"
[[ -n "$app" ]] || { echo "usage: tools/icon-check.sh <app>" >&2; exit 2; }
# PlistBuddy prints its complaint about a missing key on stdout, which is why its status decides.
icon="$(/usr/libexec/PlistBuddy -c "Print :CFBundleIconFile" "$app/Contents/Info.plist" 2> /dev/null)" || icon=""
if [[ -z "$icon" ]]; then
  echo "icon-check: $app has no CFBundleIconFile, so the Dock and Finder draw macOS's blank icon" >&2
  exit 1
fi
for file in "${icon%.icns}.icns" Assets.car; do
  [[ -s "$app/Contents/Resources/$file" ]] || { echo "icon-check: $app holds no $file" >&2; exit 1; }
done
echo "icon-check: $app has its icon, ${icon%.icns}"
