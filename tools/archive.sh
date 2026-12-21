#!/bin/bash
# M40.F9: builds the archive a release is distributed from, build/release/Margin-<version>.xcarchive,
# as the one build that says MarginReleased YES. Its title bar reads Version x.y.z, and every other
# build's reads Version x.y.z (not released). The owner opens the archive in Xcode's Organizer and
# chooses Distribute App, then Direct Distribution.
# It refuses, before building, a tree that differs from HEAD, since the app names its commit, a
# version the feed already offers, and a changelog that does not head the version with a date, since
# the app shows that page as What's new. An archive that fails a check is taken away, so none is
# left to distribute.
# OUT, PROJECT, FEED, CHANGELOG, ARCHIVE_SHA, ARCHIVE_BUILD and ARCHIVE_CHECK are for
# tools/archive.test.mjs, which cannot sign with Developer ID.
set -uo pipefail
cd "$(dirname "$0")/.."
out="${OUT:-build/release}"
project="${PROJECT:-project.yml}"
feed="${FEED:-packaging/appcast.xml}"
changelog="${CHANGELOG:-CHANGELOG.md}"
check="${ARCHIVE_CHECK:-tools/release-check.sh}"

sha="${ARCHIVE_SHA:-$(tools/git-sha.sh)}"
if [[ ! "$sha" =~ ^[0-9a-f]{7,40}$ ]]; then
  echo "archive: the tree is at ${sha:-no commit}, and a release is built from one commit with nothing changed. Commit first" >&2
  exit 1
fi
version="$(sed -nE 's/^ +MARKETING_VERSION: "([0-9]+\.[0-9]+\.[0-9]+)"$/\1/p' "$project")"
if [[ -z "$version" ]]; then
  echo "archive: $project has no MARKETING_VERSION of three numbers such as 1.2.3" >&2
  exit 1
fi
pattern="${version//./\\.}"
if grep -Eq "<sparkle:version>${pattern}</sparkle:version>" "$feed"; then
  echo "archive: the feed already offers $version. Raise MARKETING_VERSION in $project first" >&2
  exit 1
fi
if ! grep -Eq "^## ${pattern}, [0-9]{4}-[0-9]{2}-[0-9]{2}$" "$changelog"; then
  echo "archive: $changelog does not head $version with the day it is published" >&2
  exit 1
fi

archive="$out/Margin-$version.xcarchive"
log="$out/archive-$version.log"
app="$archive/Products/Applications/Margin.app"
mkdir -p "$out"
# An earlier run's archive goes first, so a refused run leaves none that looks current.
rm -rf "$archive"
fail() {
  rm -rf "$archive"
  echo "archive: $1" >&2
  exit 1
}

if [[ -n "${ARCHIVE_BUILD:-}" ]]; then
  "$ARCHIVE_BUILD" "$archive" "$sha" > "$log" 2>&1
else
  xcodebuild -project Margin.xcodeproj -scheme Margin -configuration Release -destination 'generic/platform=macOS' \
    -derivedDataPath build/DerivedData archive -archivePath "$archive" MARGIN_GIT_SHA="$sha" MARGIN_RELEASED=YES > "$log" 2>&1
fi
status=$?
(( status == 0 )) || fail "the build exited $status, see $log"
[[ -d "$app" ]] || fail "the build left no app at $app, see $log"

"$check" "$app" || fail "the check refused $app"
tools/released-check.sh "$app" || fail "$app is not a released build"
built="$(tools/app-version.sh "$app" archive)" || fail "$app has no version"
[[ "$built" == "$version" ]] || fail "$app is $built, and $project says $version"
named="$(/usr/libexec/PlistBuddy -c 'Print :MarginGitSHA' "$app/Contents/Info.plist" 2> /dev/null)" || named=""
[[ "$named" == "$sha" ]] || fail "$app names the commit ${named:-nothing}, and the tree is at $sha"
echo "archive: $archive holds Margin $version from $sha. Open it in Xcode, then Distribute App and Direct Distribution"
