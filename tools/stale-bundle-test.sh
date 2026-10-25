#!/bin/bash
# Proves make build never ships a stale web bundle. Edits a web source and builds, and the
# app's bundle hash must change. Restores the source and builds, and the hash must return.
set -euo pipefail
cd "$(dirname "$0")/.."

source_file=web/src/main.ts
web_dir=build/DerivedData/Build/Products/Debug/Margin.app/Contents/Resources/Web
log=$(mktemp)
backup=$(mktemp)
cp "$source_file" "$backup"
trap 'cp "$backup" "$source_file"; rm -f "$backup" "$log"' EXIT

build() {
  if ! make build > "$log" 2>&1; then
    tail -20 "$log" >&2
    echo "stale-bundle-test: make build failed" >&2
    exit 1
  fi
}

app_hash() {
  if [[ ! -f "$web_dir/bundle-hash.txt" ]]; then
    echo "stale-bundle-test: $web_dir/bundle-hash.txt does not exist" >&2
    exit 1
  fi
  local recorded computed
  recorded=$(cat "$web_dir/bundle-hash.txt")
  computed=$(node tools/bundle-hash.mjs "$web_dir")
  if [[ "$recorded" != "$computed" ]]; then
    echo "stale-bundle-test: app bundle-hash.txt says $recorded but its files hash to $computed" >&2
    exit 1
  fi
  echo "$recorded"
}

build
before=$(app_hash)
printf '\ndocument.body.dataset.staleProbe = "%s";\n' "$(date +%s)" >> "$source_file"
build
edited=$(app_hash)
cp "$backup" "$source_file"
cmp "$backup" "$source_file"
build
restored=$(app_hash)

echo "before   $before"
echo "edited   $edited"
echo "restored $restored"
if [[ "$edited" == "$before" ]]; then
  echo "stale-bundle-test: the app's bundle hash did not change after editing $source_file" >&2
  exit 1
fi
if [[ "$restored" != "$before" ]]; then
  echo "stale-bundle-test: restoring $source_file did not restore the bundle hash" >&2
  exit 1
fi
echo "stale-bundle-test: pass"
