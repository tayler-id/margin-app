#!/bin/bash
# A throwaway PostgreSQL and MySQL for the database drivers, on loopback only, with TLS, then
# AppDatabaseTests against them. Its data sits in a temp folder and goes when this ends. Outside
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
# It names 127.0.0.1 and ::1 alone, so a connection to localhost must fail the name check.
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
subjectAltName = IP:127.0.0.1, IP:::1
CNF
openssl req -new -x509 -days 2 -nodes -newkey rsa:2048 -keyout "$place/ca.key" -out "$place/ca.crt" -subj "/CN=Margin db-test authority" -config "$place/ca.cnf" -extensions ca > /dev/null 2>&1
openssl req -new -nodes -newkey rsa:2048 -keyout "$place/data/server.key" -out "$place/server.csr" -subj "/CN=127.0.0.1" -config "$place/ca.cnf" > /dev/null 2>&1
openssl x509 -req -days 2 -in "$place/server.csr" -CA "$place/ca.crt" -CAkey "$place/ca.key" -CAcreateserial -out "$place/data/server.crt" -extfile "$place/ca.cnf" -extensions server > /dev/null 2>&1
openssl x509 -in "$place/ca.crt" -outform der -out "$place/ca.der"
chmod 600 "$place/data/server.key"
cat >> "$place/data/postgresql.conf" <<CONF
port = $port
listen_addresses = '127.0.0.1,::1'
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

# A throwaway MySQL beside it, from the same authority. Its folder sits under /tmp, as its socket's
# path must fit in 104 bytes. Root signs in over that socket alone, with no password.
mybin="${MY_BIN:-/opt/homebrew/opt/mysql/bin}"
[[ -x "$mybin/mysqld" ]] || { echo "db-test: no MySQL in $mybin, so set MY_BIN" >&2; exit 1; }
myplace="$(mktemp -d /tmp/mdb.XXXXXX)"
myport=54332
mypassword="$(openssl rand -hex 16)"
mystarted=""
stop_mysql() {
  if [[ -n "$mystarted" ]]; then "$mybin/mysqladmin" --no-defaults -uroot --socket="$myplace/s" shutdown > /dev/null 2>&1 || kill "$(cat "$myplace/pid")" 2> /dev/null || true; fi
  rm -rf "$myplace"
}
trap 'stop_mysql; cleanup' EXIT
openssl req -new -nodes -newkey rsa:2048 -keyout "$myplace/server.key" -out "$myplace/server.csr" -subj "/CN=127.0.0.1" -config "$place/ca.cnf" > /dev/null 2>&1
openssl x509 -req -days 2 -in "$myplace/server.csr" -CA "$place/ca.crt" -CAkey "$place/ca.key" -CAcreateserial -out "$myplace/server.crt" -extfile "$place/ca.cnf" -extensions server > /dev/null 2>&1
"$mybin/mysqld" --no-defaults --initialize-insecure --datadir="$myplace/data" > "$myplace/init.log" 2>&1
"$mybin/mysqld" --no-defaults --datadir="$myplace/data" --port="$myport" --bind-address=127.0.0.1,::1 --socket="$myplace/s" --mysqlx=OFF \
  --skip-name-resolve --ssl-ca="$place/ca.crt" --ssl-cert="$myplace/server.crt" --ssl-key="$myplace/server.key" \
  --pid-file="$myplace/pid" --log-error="$myplace/server.log" > /dev/null 2>&1 &
mystarted=1
for _ in $(seq 1 120); do [[ -S "$myplace/s" ]] && break; sleep 0.25; done
[[ -S "$myplace/s" ]] || { echo "db-test: MySQL did not start, see $myplace/server.log" >&2; exit 1; }
"$mybin/mysql" --no-defaults -uroot --socket="$myplace/s" -e "CREATE USER 'margin'@'%' IDENTIFIED WITH caching_sha2_password BY '$mypassword'; GRANT ALL ON *.* TO 'margin'@'%'"
myversion="$("$mybin/mysql" --no-defaults -uroot --socket="$myplace/s" -N -e 'SELECT VERSION()')"
echo "db-test: MySQL $myversion on port $myport, TLS on"

# A throwaway sshd beside them, on loopback, for a connection that goes through an SSH host (M35.5).
# It runs as this user, takes one key made here and no password, and forwards only to the two
# servers above and to port 1, where nothing listens. Its client config names it four ways: with
# its key known, with no known key, with a key it does not take, and with a key that has a
# passphrase. askpass is the program ssh would run to ask for that passphrase, and it leaves a
# file when it is run, so a test can tell that Margin's ssh never asked.
sshplace="$(mktemp -d /tmp/mssh.XXXXXX)"
sshport=54333
sshstarted=""
stop_sshd() {
  if [[ -n "$sshstarted" && -f "$sshplace/sshd.pid" ]]; then kill "$(cat "$sshplace/sshd.pid")" 2> /dev/null || true; fi
  rm -rf "$sshplace"
}
trap 'stop_sshd; stop_mysql; cleanup' EXIT
ssh-keygen -q -t ed25519 -N '' -f "$sshplace/host_key"
ssh-keygen -q -t ed25519 -N '' -f "$sshplace/client_key"
ssh-keygen -q -t ed25519 -N '' -f "$sshplace/other_key"
ssh-keygen -q -t ed25519 -N 'margin-db-test' -f "$sshplace/locked_key"
cat "$sshplace/client_key.pub" "$sshplace/locked_key.pub" > "$sshplace/authorized_keys"
printf '#!/bin/sh\n: > "$0.asked"\necho margin-db-test\n' > "$sshplace/askpass"
chmod +x "$sshplace/askpass"
cat > "$sshplace/sshd_config" <<CONF
Port $sshport
ListenAddress 127.0.0.1
HostKey $sshplace/host_key
PidFile $sshplace/sshd.pid
AuthorizedKeysFile $sshplace/authorized_keys
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
UsePAM no
StrictModes no
AllowTcpForwarding yes
PermitOpen 127.0.0.1:$port localhost:$port 127.0.0.1:$myport 127.0.0.1:1
CONF
/usr/sbin/sshd -f "$sshplace/sshd_config" -E "$sshplace/sshd.log"
sshstarted=1
echo "[127.0.0.1]:$sshport $(cat "$sshplace/host_key.pub")" > "$sshplace/known_hosts"
: > "$sshplace/no_hosts"
client() {
  cat <<CONF
Host $1
  HostName 127.0.0.1
  Port $sshport
  User $(id -un)
  IdentityFile $sshplace/$2
  IdentitiesOnly yes
  IdentityAgent none
  UserKnownHostsFile $sshplace/$3
  StrictHostKeyChecking yes
CONF
}
{ client margin-db-test client_key known_hosts; client margin-unknown client_key no_hosts; client margin-denied other_key known_hosts; client margin-locked locked_key known_hosts; } > "$sshplace/config"
for _ in $(seq 1 40); do [[ -f "$sshplace/sshd.pid" ]] && break; sleep 0.25; done
/usr/bin/ssh -F "$sshplace/config" -o BatchMode=yes -o ConnectTimeout=5 margin-db-test true \
  || { echo "db-test: the throwaway sshd took no connection, see $sshplace/sshd.log" >&2; cat "$sshplace/sshd.log" >&2; exit 1; }
echo "db-test: sshd on port $sshport, one key"

mkdir -p build
log=build/db-test.log
xcodegen generate --quiet
status=0
TEST_RUNNER_MARGIN_PG_PORT="$port" TEST_RUNNER_MARGIN_PG_PASSWORD="$password" TEST_RUNNER_MARGIN_PG_CA="$place/ca.der" TEST_RUNNER_MARGIN_PG_BIN="$bin" \
  TEST_RUNNER_MARGIN_MY_PORT="$myport" TEST_RUNNER_MARGIN_MY_PASSWORD="$mypassword" TEST_RUNNER_MARGIN_MY_CA="$place/ca.der" TEST_RUNNER_MARGIN_MY_BIN="$mybin" TEST_RUNNER_MARGIN_MY_SOCKET="$myplace/s" \
  TEST_RUNNER_MARGIN_SSH_CONFIG="$sshplace/config" TEST_RUNNER_MARGIN_SSH_ASKPASS="$sshplace/askpass" \
  xcodebuild -project Margin.xcodeproj -scheme Margin -destination 'platform=macOS' -derivedDataPath build/DerivedData \
  "MARGIN_GIT_SHA=$(tools/git-sha.sh)" -configuration Debug test "-only-testing:AppDatabaseTests${ONLY:+/$ONLY}" \
  -test-timeouts-enabled YES -default-test-execution-time-allowance 120 > "$log" 2>&1 || status=$?
grep -E "^(Test Case .*(passed|failed)|.*error: |\s+Executed [0-9]+ tests)" "$log" | sed "s#$PWD/##" || true
if [[ $status -ne 0 ]]; then
  echo "db-test: AppDatabaseTests failed, see $log" >&2
  exit 1
fi
echo "db-test: AppDatabaseTests passed"
