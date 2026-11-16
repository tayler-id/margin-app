#!/bin/bash
# M30.3: writes build/release/margin.rb, the Homebrew cask for the owner's tap, from
# packaging/margin.rb.in, with the app's version and the checksum make package wrote, once the zip
# still matches it. RELEASES is the base of the release's URL, and it goes inside a Ruby string, so
# only a plain https URL is taken. ruby -c must pass the cask, or none is left.
set -uo pipefail
cd "$(dirname "$0")/.."
app="${1:-build/DerivedData/Build/Products/Release/Margin.app}"
out="${OUT:-build/release}"
releases="${RELEASES:-https://github.com/tayler-id/margin-releases/releases/download}"
# CASK_TEMPLATE is for tools/cask.test.mjs, which hands it a broken one.
template="${CASK_TEMPLATE:-packaging/margin.rb.in}"
# An earlier run's cask goes first, so a refused run leaves none that looks current.
rm -f "$out/margin.rb"

if [[ ! "$releases" =~ ^https://[A-Za-z0-9._~/-]*[A-Za-z0-9._~-]$ ]]; then
  echo "cask: RELEASES must be an https URL with no quote, space or trailing slash, not $releases" >&2
  exit 1
fi
version="$(tools/app-version.sh "$app" cask)" || exit 1
name="Margin-$version.zip"
if [[ ! -f "$out/$name.sha256" ]]; then
  echo "cask: there is no $out/$name.sha256, so run make package first" >&2
  exit 1
fi
if ! (cd "$out" && shasum -a 256 -c "$name.sha256" > /dev/null 2>&1); then
  echo "cask: $out/$name does not match its checksum, so run make package again" >&2
  exit 1
fi
hash="$(cut -d' ' -f1 "$out/$name.sha256")"
sed -e "s|@VERSION@|$version|" -e "s|@SHA256@|$hash|" -e "s|@RELEASES@|$releases|" "$template" > "$out/margin.rb.part"
if ! /usr/bin/ruby -c "$out/margin.rb.part" > /dev/null; then
  rm -f "$out/margin.rb.part"
  echo "cask: ruby -c refused the cask" >&2
  exit 1
fi
mv "$out/margin.rb.part" "$out/margin.rb"
echo "cask: $out/margin.rb for Margin $version"
