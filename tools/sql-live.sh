#!/bin/bash
# M22.3: runs the SQL Margin writes for another database through that database. Each
# <name>.source.sql in DIR goes through a throwaway PostgreSQL, each <name>.sqlite.sql through
# sqlite3 in memory, and each <name>.mysql.sql through a throwaway MySQL, every one in a database
# of its own. The servers listen on a socket in a temp folder and on no port, and their data goes
# when this ends. Outside make check, which starts no server. Exits 1 when any file is refused,
# and 2 when a kind of file has none, so a missing fixture never reads as a pass.
set -uo pipefail
cd "$(dirname "$0")/.."
dir="${DIR:-build/sql-live}"
pgbin="${PG_BIN:-/opt/homebrew/bin}"
mybin="${MY_BIN:-/opt/homebrew/opt/mysql/bin}"
[[ -d "$dir" ]] || { echo "sql-live: no folder $dir" >&2; exit 2; }
[[ -x "$pgbin/initdb" ]] || { echo "sql-live: no PostgreSQL in $pgbin, so set PG_BIN" >&2; exit 2; }
[[ -x "$mybin/mysqld" ]] || { echo "sql-live: no MySQL in $mybin, so set MY_BIN" >&2; exit 2; }

# Under /tmp, since a socket's path must fit in 104 bytes.
place="$(mktemp -d /tmp/msl.XXXXXX)"
pg_started=""
my_started=""
cleanup() {
  [[ -n "$pg_started" ]] && "$pgbin/pg_ctl" -D "$place/pg" -m immediate -w stop > /dev/null 2>&1
  [[ -n "$my_started" ]] && { "$mybin/mysqladmin" --no-defaults -uroot --socket="$place/my.sock" shutdown > /dev/null 2>&1 || kill "$(cat "$place/my.pid" 2> /dev/null)" 2> /dev/null; }
  rm -rf "$place"
}
trap cleanup EXIT

"$pgbin/initdb" -D "$place/pg" -U margin --auth=trust -E UTF8 > "$place/initdb.log" 2>&1 || { echo "sql-live: initdb failed, see $place/initdb.log" >&2; trap - EXIT; exit 2; }
printf "listen_addresses = ''\nunix_socket_directories = '%s'\n" "$place" >> "$place/pg/postgresql.conf"
"$pgbin/pg_ctl" -D "$place/pg" -l "$place/pg.log" -w start > /dev/null 2>&1 || { echo "sql-live: PostgreSQL did not start" >&2; exit 2; }
pg_started=1
pg() { "$pgbin/psql" -h "$place" -U margin -v ON_ERROR_STOP=1 -q "$@"; }

"$mybin/mysqld" --no-defaults --initialize-insecure --datadir="$place/my" > "$place/my-init.log" 2>&1 || { echo "sql-live: mysqld could not make its data folder" >&2; exit 2; }
"$mybin/mysqld" --no-defaults --datadir="$place/my" --skip-networking --socket="$place/my.sock" --mysqlx=OFF --pid-file="$place/my.pid" --log-error="$place/my.log" > /dev/null 2>&1 &
my_started=1
for _ in $(seq 1 120); do [[ -S "$place/my.sock" ]] && break; sleep 0.25; done
[[ -S "$place/my.sock" ]] || { echo "sql-live: MySQL did not start" >&2; exit 2; }
my() { "$mybin/mysql" --no-defaults -uroot --socket="$place/my.sock" "$@"; }

echo "sql-live: PostgreSQL $(pg -d postgres -Atc 'show server_version'), SQLite $(/usr/bin/sqlite3 --version | cut -d' ' -f1), MySQL $(my -N -e 'SELECT VERSION()')"

failed=0
ran_source=0
ran_sqlite=0
ran_mysql=0
count=0
for file in "$dir"/*.sql; do
  [[ -e "$file" ]] || continue
  count=$((count + 1))
  name="$(basename "$file" .sql)"
  database="d$count"
  case "$name" in
    *.source)
      ran_source=$((ran_source + 1))
      pg -d postgres -c "CREATE DATABASE $database" && out="$(pg -d "$database" -f "$file" 2>&1)" ;;
    *.sqlite)
      ran_sqlite=$((ran_sqlite + 1))
      out="$(/usr/bin/sqlite3 -bail :memory: < "$file" 2>&1)" ;;
    *.mysql)
      ran_mysql=$((ran_mysql + 1))
      my -e "CREATE DATABASE $database" && out="$(my "$database" < "$file" 2>&1)" ;;
    *)
      echo "sql-live: $name is none of source, sqlite or mysql" >&2
      failed=1
      continue ;;
  esac
  status=$?
  # A check reads back what the file left, in the same database, so a file that runs and means
  # something else fails (M24.398). SQLite's database is in memory, so its check runs with the file.
  if [[ $status -eq 0 && -f "$dir/$name.check" ]]; then
    case "$name" in
      *.source) held="$(pg -d "$database" -At -f "$dir/$name.check" 2>&1)" ;;
      *.sqlite) held="$(cat "$file" "$dir/$name.check" | /usr/bin/sqlite3 -bail :memory: 2>&1)" ;;
      *.mysql) held="$(my -N -r "$database" < "$dir/$name.check" 2>&1)" ;;
    esac
    status=$?
    [[ $status -eq 0 ]] || out="its check: $held"
    wanted="$(cat "$dir/$name.expect")"
    if [[ $status -eq 0 && "$held" != "$wanted" ]]; then
      out="it holds $(printf '%q' "$held") where $(printf '%q' "$wanted") was wanted"
      status=1
    fi
  fi
  if [[ $status -eq 0 ]]; then
    echo "sql-live: pass $name"
  else
    echo "sql-live: FAIL $name: $(printf '%s' "$out" | head -3 | tr '\n' ' ')"
    failed=1
  fi
done

if (( ran_source == 0 || ran_sqlite == 0 || ran_mysql == 0 )); then
  echo "sql-live: $dir holds $ran_source source, $ran_sqlite sqlite and $ran_mysql mysql files, and needs at least one of each" >&2
  exit 2
fi
echo "sql-live: $ran_source source, $ran_sqlite sqlite and $ran_mysql mysql files, $([[ $failed -eq 0 ]] && echo "all taken" || echo "some refused")"
exit $failed
