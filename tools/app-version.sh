#!/bin/bash
# Prints the app's CFBundleShortVersionString, or says under the caller's name what is wrong with it
# and exits 1, so make package, make notarize and make cask read the version one way.
# PlistBuddy prints its complaint about a missing file on stdout, which is why its status decides.
# tools/app-version.sh <app> <caller>
set -uo pipefail
app="$1"
caller="$2"
version="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Contents/Info.plist" 2> /dev/null)" || version=""
if [[ ! "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "$caller: the app's version is ${version:-missing}, not three numbers such as 1.2.3" >&2
  exit 1
fi
echo "$version"
