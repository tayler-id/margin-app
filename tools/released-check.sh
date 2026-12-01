#!/bin/bash
# M40.F9: passes only when the app at $1 is a released build. Its Info.plist says MarginReleased
# YES, so its title bar reads Version x.y.z without "(not released)", and it names one commit and
# no dirty tree. make archive runs it on the archive's app, and a release's publish steps run it
# on the app Xcode exports.
# tools/released-check.sh <app>
set -uo pipefail
cd "$(dirname "$0")/.."
app="${1:-}"
[[ -n "$app" ]] || { echo "usage: tools/released-check.sh <app>" >&2; exit 2; }
plist="$app/Contents/Info.plist"
# PlistBuddy prints its complaint about a missing key on stdout, which is why its status decides.
key() { /usr/libexec/PlistBuddy -c "Print :$1" "$plist" 2> /dev/null || echo ""; }

version="$(tools/app-version.sh "$app" released-check)" || exit 1
released="$(key MarginReleased)"
sha="$(key MarginGitSHA)"
if [[ "$released" != "YES" ]]; then
  echo "released-check: $app says MarginReleased ${released:-nothing}, so its title bar reads Version $version (not released). Build a release with make archive" >&2
  exit 1
fi
if [[ ! "$sha" =~ ^[0-9a-f]{7,40}$ ]]; then
  echo "released-check: $app names the commit ${sha:-nothing}, not one commit" >&2
  exit 1
fi
echo "released-check: $app is Margin $version from $sha, built as a release"
