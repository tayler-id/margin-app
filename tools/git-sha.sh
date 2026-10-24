#!/bin/bash
# Prints the short HEAD SHA, with -dirty when tracked files differ from HEAD.
set -euo pipefail

cd "$(dirname "$0")/.."
sha=$(git rev-parse --short HEAD)
if ! git diff --quiet HEAD; then
  sha="$sha-dirty"
fi
echo "$sha"
