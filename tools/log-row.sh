#!/bin/bash
# Appends one row to docs/trail.tsv. TRAIL overrides the path so tests can use a temp file.
set -euo pipefail

trail="${TRAIL:-$(cd "$(dirname "$0")/.." && pwd)/docs/trail.tsv}"

if [[ $# -ne 5 ]]; then
  echo "usage: tools/log-row.sh <phase> <decision> <why> <evidence> <result>" >&2
  exit 2
fi

n=0
for field in "$@"; do
  n=$((n + 1))
  if [[ -z "$field" ]]; then
    echo "log-row.sh: field $n is empty" >&2
    exit 2
  fi
  if [[ "$field" == *$'\t'* || "$field" == *$'\n'* ]]; then
    echo "log-row.sh: field $n holds a tab or a newline" >&2
    exit 2
  fi
done

printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$@" >> "$trail"
