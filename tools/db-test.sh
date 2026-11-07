#!/bin/bash
# A throwaway PostgreSQL for the database drivers, on loopback only, with TLS and SCRAM. Its data sits
# in a temp folder and goes when this ends. Outside make check, which never opens a port.
set -euo pipefail
cd "$(dirname "$0")/.."
bin="${PG_BIN:-/opt/homebrew/bin}"
[[ -x "$bin/initdb" ]] || { echo "db-test: no PostgreSQL in $bin, so set PG_BIN" >&2; exit 1; }
place="$(mktemp -d -t margin-db)"
port=54331
password="$(openssl rand -hex 16)"
started=""
cleanup() {
  if [[ -n "$started" ]]; then "$bin/pg_ctl" -D "$place/data" -m immediate -w stop > /dev/null 2>&1 || true; fi
  rm -rf "$place"
}
trap cleanup EXIT

printf '%s\n' "$password" > "$place/password"
"$bin/initdb" -D "$place/data" -U margin --auth=scram-sha-256 --pwfile="$place/password" -E UTF8 > "$place/initdb.log"
openssl req -new -x509 -days 2 -nodes -out "$place/data/server.crt" -keyout "$place/data/server.key" -subj "/CN=localhost" > /dev/null 2>&1
chmod 600 "$place/data/server.key"
cat >> "$place/data/postgresql.conf" <<CONF
port = $port
listen_addresses = '127.0.0.1'
unix_socket_directories = ''
ssl = on
CONF
"$bin/pg_ctl" -D "$place/data" -l "$place/server.log" -w start > /dev/null
started=1

ask() { PGPASSWORD="$password" "$bin/psql" -h 127.0.0.1 -p "$port" -U margin -d postgres -Atc "$1"; }
version="$(ask 'show server_version')"
secure="$(ask 'select ssl from pg_stat_ssl where pid = pg_backend_pid()')"
[[ "$secure" == t ]] || { echo "db-test: the connection did not use TLS" >&2; exit 1; }
echo "db-test: PostgreSQL $version on port $port, TLS on"
