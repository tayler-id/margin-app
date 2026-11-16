#!/bin/bash
# M30.1: packs the Release app that tools/release-check.sh passes into build/release/Margin-<version>.zip
# with ditto, which keeps a bundle's symlinks and signature, and writes the zip's SHA-256 beside it.
# Then it unpacks the zip into a temp folder and runs the same check on the copy, and shasum -c on the
# zip, each judged by its own exit status. A zip that fails is taken away, so none is left to publish.
# PACKAGE_CHECK and OUT are for tools/package.test.mjs, which cannot sign with Developer ID.
set -uo pipefail
cd "$(dirname "$0")/.."
app="${1:-build/DerivedData/Build/Products/Release/Margin.app}"
out="${OUT:-build/release}"
check="${PACKAGE_CHECK:-tools/release-check.sh}"

version="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Contents/Info.plist" 2> /dev/null)"
if [[ ! "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "package: the app's version is ${version:-missing}, not three numbers such as 1.2.3" >&2
  exit 1
fi
if ! "$check" "$app"; then
  echo "package: the check refused $app" >&2
  exit 1
fi

name="Margin-$version.zip"
mkdir -p "$out"
rm -f "$out/$name" "$out/$name.sha256"
fail() {
  rm -f "$out/$name" "$out/$name.sha256"
  echo "package: $1" >&2
  exit 1
}
ditto -c -k --keepParent "$app" "$out/$name" || fail "ditto could not pack $app"
(cd "$out" && shasum -a 256 "$name" > "$name.sha256") || fail "shasum could not read $name"

place="$(mktemp -d -t margin-package)"
trap 'rm -rf "$place"' EXIT
ditto -x -k "$out/$name" "$place" || fail "ditto could not unpack $name"
[[ -d "$place/Margin.app" ]] || fail "$name holds no Margin.app at its top"
"$check" "$place/Margin.app" || fail "the copy unpacked from $name fails the check"
(cd "$out" && shasum -a 256 -c "$name.sha256" > /dev/null) || fail "$name does not match its checksum"
echo "package: $out/$name, sha256 $(cut -d' ' -f1 "$out/$name.sha256")"
