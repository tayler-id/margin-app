#!/bin/bash
# Puts veraPDF 1.30.3 and the Java runtime it runs on into build/tools/, which the owner allowed on
# 2026-11-22, and prints the two paths make pdf-ua needs. It downloads only what is missing, and
# keeps an archive only when its SHA-256 is the one written here.
set -euo pipefail
cd "$(dirname "$0")/.."

jre_dir=build/tools/temurin-21.0.13_9
jre_archive=OpenJDK21U-jre_aarch64_mac_hotspot_21.0.13_9.tar.gz
jre_url="https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13%2B9/$jre_archive"
jre_sha=225bab0a09491ef06835488cd942f5d2befa9a0410a2484f0c8bbcf7506ec09a
jre_home="$jre_dir/unpacked/jdk-21.0.13+9-jre/Contents/Home"

vera_dir=build/tools/verapdf-1.30.3
vera_archive=verapdf-greenfield-1.30.3-installer.zip
vera_url="https://software.verapdf.org/rel/1.30/$vera_archive"
vera_sha=b512bf24945503a33fc10738ecffc1f2dccaaf8593a448e94ee9ac86a9559a59
vera="$vera_dir/installed/verapdf"

fail() { echo "pdf-ua-tools: $1" >&2; exit 1; }

# fetch <folder> <archive> <url> <sha256>
fetch() {
  mkdir -p "$1"
  if [[ ! -f "$1/$2" ]]; then
    echo "pdf-ua-tools: downloading $2" >&2
    curl --fail --silent --show-error --location --output "$1/$2.part" "$3" || fail "could not download $3"
    mv "$1/$2.part" "$1/$2"
  fi
  local sum
  sum=$(shasum -a 256 "$1/$2" | cut -d' ' -f1)
  if [[ "$sum" != "$4" ]]; then
    rm -f "$1/$2"
    fail "$2 has SHA-256 $sum, not $4, so it is taken away"
  fi
}

if [[ ! -x "$jre_home/bin/java" ]]; then
  [[ "$(uname -m)" == arm64 ]] || fail "the Java runtime named here is for Apple silicon, and this Mac is $(uname -m)"
  fetch "$jre_dir" "$jre_archive" "$jre_url" "$jre_sha"
  rm -rf "$jre_dir/unpacked"
  mkdir -p "$jre_dir/unpacked"
  tar -xzf "$jre_dir/$jre_archive" -C "$jre_dir/unpacked"
  [[ -x "$jre_home/bin/java" ]] || fail "$jre_archive holds no $jre_home/bin/java"
fi

if [[ ! -x "$vera" ]]; then
  fetch "$vera_dir" "$vera_archive" "$vera_url" "$vera_sha"
  rm -rf "$vera_dir/unpacked" "$vera_dir/installed"
  mkdir -p "$vera_dir/unpacked"
  unzip -q "$vera_dir/$vera_archive" -d "$vera_dir/unpacked"
  echo "INSTALL_PATH=$PWD/$vera_dir/installed" > "$vera_dir/options.properties"
  # veraPDF ships as an IzPack installer, which a properties file answers with no window.
  "$jre_home/bin/java" -jar "$vera_dir/unpacked/verapdf-greenfield-1.30.3/verapdf-izpack-installer-1.30.3.jar" -options "$vera_dir/options.properties" > "$vera_dir/install.log" 2>&1 \
    || fail "veraPDF's installer failed, see $vera_dir/install.log"
  [[ -x "$vera" ]] || fail "veraPDF's installer left no $vera"
fi

echo "JAVA_HOME=$PWD/$jre_home"
echo "VERAPDF=$PWD/$vera"
