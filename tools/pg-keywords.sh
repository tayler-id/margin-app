#!/bin/bash
# M24.393: writes the words PostgreSQL reserves, as its own pg_get_keywords() lists them, into
# web/src/schema/reserved.json, so a rename can quote a new name SQL would not take bare. The
# server listens on a socket in a temp folder and on no port, and its data goes when this ends.
# Outside make check, which starts no server.
set -uo pipefail
cd "$(dirname "$0")/.."
pgbin="${PG_BIN:-/opt/homebrew/bin}"
out="web/src/schema/reserved.json"
[[ -x "$pgbin/initdb" ]] || { echo "pg-keywords: no PostgreSQL in $pgbin, so set PG_BIN" >&2; exit 2; }

# Under /tmp, since a socket's path must fit in 104 bytes.
place="$(mktemp -d /tmp/mpk.XXXXXX)"
started=""
cleanup() {
  [[ -n "$started" ]] && "$pgbin/pg_ctl" -D "$place/pg" -m immediate -w stop > /dev/null 2>&1
  rm -rf "$place"
}
trap cleanup EXIT

"$pgbin/initdb" -D "$place/pg" -U margin --auth=trust -E UTF8 > "$place/initdb.log" 2>&1 || { echo "pg-keywords: initdb failed" >&2; exit 2; }
printf "listen_addresses = ''\nunix_socket_directories = '%s'\n" "$place" >> "$place/pg/postgresql.conf"
"$pgbin/pg_ctl" -D "$place/pg" -l "$place/pg.log" -w start > /dev/null 2>&1 || { echo "pg-keywords: PostgreSQL did not start" >&2; exit 2; }
started=1
pg() { "$pgbin/psql" -h "$place" -U margin -d postgres -v ON_ERROR_STOP=1 -Atq "$@"; }
version="$(pg -c 'show server_version')" || exit 1
# R is reserved, and T may not be a function or a type name, so neither is safe as a table's or a column's name bare.
words="$(pg -c "select word from pg_get_keywords() where catcode in ('R', 'T') order by word")" || exit 1
[[ -n "$words" ]] || { echo "pg-keywords: no words came back" >&2; exit 1; }
{
  printf '{\n  "from": "pg_get_keywords() on PostgreSQL %s, catcode R and T",\n  "words": [\n' "$version"
  printf '%s\n' "$words" | sed 's/.*/    "&"/' | paste -sd ',' - | sed 's/,/,\n/g'
  printf '  ]\n}\n'
} > "$out"
echo "pg-keywords: $(printf '%s\n' "$words" | wc -l | tr -d ' ') words from PostgreSQL $version into $out"
