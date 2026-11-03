#!/bin/bash
# M11.3: copies the signed Release build to /Applications, launches it, and checks that the copy
# running is the one built from HEAD. Its first launch from /Applications turns launch at login on
# (LoginItemDefault), and the app logs SMAppService's status, which this prints.
set -uo pipefail
cd "$(dirname "$0")/.."
built="build/DerivedData/Build/Products/Release/Margin.app"
installed="/Applications/Margin.app"
running() { pgrep -f "^${installed}/Contents/MacOS/Margin" || true; }

[[ -d "$built" ]] || { echo "install: no Release build at ${built}; run make release" >&2; exit 1; }
if [[ -n "$(running)" ]]; then
  # A quit through the app saves the open note first, as ⌘Q does.
  osascript -e "tell application \"${installed}\" to quit" || exit 1
  for _ in $(seq 50); do [[ -z "$(running)" ]] && break; sleep 0.1; done
  [[ -z "$(running)" ]] || { echo "install: the installed Margin did not quit" >&2; exit 1; }
fi
since="$(date '+%Y-%m-%d %H:%M:%S')"
ditto "$built" "${installed}.new" && rm -rf "$installed" && mv "${installed}.new" "$installed" || { echo "install: could not copy to ${installed}" >&2; exit 1; }
tools/release-check.sh "$installed" || exit 1
open "$installed" || exit 1
for _ in $(seq 50); do [[ -n "$(running)" ]] && break; sleep 0.1; done
[[ -n "$(running)" ]] || { echo "install: ${installed} is not running" >&2; exit 1; }
sha="$(/usr/libexec/PlistBuddy -c 'Print :MarginGitSHA' "${installed}/Contents/Info.plist")"
head="$(git rev-parse --short HEAD)"
echo "install: ${installed} running as pid $(running), MarginGitSHA ${sha}, HEAD ${head}"
[[ "$sha" == "$head" ]] || { echo "install: the installed build is not HEAD" >&2; exit 1; }
sleep 2
/usr/bin/log show --start "$since" --predicate 'subsystem == "com.tayler.margin" AND category == "login"' --style compact | grep "launch at login" || echo "install: no launch at login line in the log yet"
