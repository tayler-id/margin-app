#!/bin/bash
# M30.2: sends M30.1's zip to Apple's notary service with the keychain profile the owner stores once,
# keeps notarytool's answer and its log in build/release/, staples the ticket to the app, packs the
# zip and its checksum again through tools/package.sh, and checks the copy the new zip holds with
# stapler validate and spctl. Each step is judged by its own exit status, and the first that fails
# stops the run. A zip that fails a check is taken away, so none is left to publish.
set -uo pipefail
cd "$(dirname "$0")/.."
app="${1:-build/DerivedData/Build/Products/Release/Margin.app}"
out="${OUT:-build/release}"
profile=margin-notary

version="$(tools/app-version.sh "$app" notarize)" || exit 1
name="Margin-$version.zip"
if [[ ! -f "$out/$name" ]]; then
  echo "notarize: there is no $out/$name, so run make package first" >&2
  exit 1
fi
answer="$out/notarize-$version.json"
log="$out/notarize-$version-log.json"
said="$out/notarize-$version-stderr.txt"
rm -f "$answer" "$log" "$said"
fail() {
  rm -f "$out/$name" "$out/$name.sha256"
  echo "notarize: $1" >&2
  exit 1
}

xcrun notarytool submit "$out/$name" --keychain-profile "$profile" --wait --timeout 1h --output-format json > "$answer" 2> "$said"
submitted=$?
if grep -q "No Keychain password item found for profile" "$said"; then
  echo "notarize: this Mac holds no notary profile named $profile. The owner stores one once, with an app-specific password:" >&2
  echo "  xcrun notarytool store-credentials $profile --apple-id <Apple ID> --team-id 2F5R44A29W" >&2
  exit 2
fi
# The answer is notarytool's JSON, with the submission's id and Accepted, Invalid or Rejected.
id="$(plutil -extract id raw -o - "$answer" 2> /dev/null)"
state="$(plutil -extract status raw -o - "$answer" 2> /dev/null)"
if [[ -n "$id" ]] && ! xcrun notarytool log "$id" --keychain-profile "$profile" "$log" > /dev/null 2>> "$said"; then
  echo "notarize: notarytool could not fetch the log of $id" >&2
fi
# No answer means Apple refused nothing, so the zip stays for another try.
if [[ -z "$state" ]]; then
  cat "$said" >&2
  echo "notarize: notarytool gave no answer and exited $submitted, so the zip is kept for another try" >&2
  exit 1
fi
if [[ "$state" != "Accepted" ]]; then
  fail "Apple answered $state for $name, notarytool exited $submitted, its log is $log"
fi

# The submission is notarized whether or not the ticket can be fetched to staple, so the zip stays.
xcrun stapler staple "$app"
stapled=$?
if (( stapled != 0 )); then
  echo "notarize: stapler staple exited $stapled, so the zip is kept unstapled for another try" >&2
  exit 1
fi
tools/package.sh "$app" > /dev/null || fail "tools/package.sh could not pack the stapled app"
place="$(mktemp -d -t margin-notarized)"
trap 'rm -rf "$place"' EXIT
ditto -x -k "$out/$name" "$place" || fail "ditto could not unpack $name"
xcrun stapler validate "$place/Margin.app"
validated=$?
(( validated == 0 )) || fail "stapler validate exited $validated on the copy unpacked from $name"
spctl --assess --type execute -vv "$place/Margin.app"
assessed=$?
(( assessed == 0 )) || fail "spctl exited $assessed on the copy unpacked from $name"
echo "notarize: $out/$name is notarized and stapled, sha256 $(cut -d' ' -f1 "$out/$name.sha256")"
