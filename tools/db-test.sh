#!/bin/bash
# A throwaway PostgreSQL for the database drivers, on loopback only, with TLS and SCRAM, then
# AppDatabaseTests against it. Its data sits in a temp folder and goes when this ends. Outside
# make check, which never opens a port.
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

# The server's certificate comes from an authority made here, so the driver checks a real chain.
# It names 127.0.0.1 alone, so a connection to localhost must fail the name check.
cat > "$place/ca.cnf" <<CNF
[req]
distinguished_name = name
[name]
[ca]
basicConstraints = critical, CA:TRUE
keyUsage = critical, keyCertSign, cRLSign
[server]
basicConstraints = CA:FALSE
keyUsage = critical, digitalSignature, keyEncipherment
extendedKeyUsage = serverAuth
subjectAltName = IP:127.0.0.1
CNF
openssl req -new -x509 -days 2 -nodes -newkey rsa:2048 -keyout "$place/ca.key" -out "$place/ca.crt" -subj "/CN=Margin db-test authority" -config "$place/ca.cnf" -extensions ca > /dev/null 2>&1
openssl req -new -nodes -newkey rsa:2048 -keyout "$place/data/server.key" -out "$place/server.csr" -subj "/CN=127.0.0.1" -config "$place/ca.cnf" > /dev/null 2>&1
openssl x509 -req -days 2 -in "$place/server.csr" -CA "$place/ca.crt" -CAkey "$place/ca.key" -CAcreateserial -out "$place/data/server.crt" -extfile "$place/ca.cnf" -extensions server > /dev/null 2>&1
openssl x509 -in "$place/ca.crt" -outform der -out "$place/ca.der"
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

mkdir -p build
log=build/db-test.log
xcodegen generate --quiet
status=0
TEST_RUNNER_MARGIN_PG_PORT="$port" TEST_RUNNER_MARGIN_PG_PASSWORD="$password" TEST_RUNNER_MARGIN_PG_CA="$place/ca.der" TEST_RUNNER_MARGIN_PG_BIN="$bin" \
  xcodebuild -project Margin.xcodeproj -scheme Margin -destination 'platform=macOS' -derivedDataPath build/DerivedData \
  "MARGIN_GIT_SHA=$(tools/git-sha.sh)" -configuration Debug test -only-testing:AppDatabaseTests \
  -test-timeouts-enabled YES -default-test-execution-time-allowance 120 > "$log" 2>&1 || status=$?
grep -E "^(Test Case .*(passed|failed)|.*error: |\s+Executed [0-9]+ tests)" "$log" | sed "s#$PWD/##" || true
if [[ $status -ne 0 ]]; then
  echo "db-test: AppDatabaseTests failed, see $log" >&2
  exit 1
fi
echo "db-test: AppDatabaseTests passed"
