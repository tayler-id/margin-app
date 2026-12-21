#!/bin/bash
# M23.1: runs each review rule's check query in a real PostgreSQL. For every <rule>.firing.sql in
# DIR it makes a database from that schema and expects each <rule>.<n>.check.sql to give at least
# one row, then makes one from <rule>.quiet.sql and expects each to give none. A check query is a
# claim about PostgreSQL's catalogs, and this is where the claim is tried. The server listens on a
# socket in a temp folder and on no port, and its data goes when this ends. Outside make check,
# which starts no server. Exits 1 when a query errs or gives the wrong count, and 2 when DIR holds
# no rule or a rule has no check, so a missing fixture never reads as a pass.
set -uo pipefail
cd "$(dirname "$0")/.."
dir="${DIR:-build/review-live}"
pgbin="${PG_BIN:-/opt/homebrew/bin}"
[[ -d "$dir" ]] || { echo "review-live: no folder $dir" >&2; exit 2; }
[[ -x "$pgbin/initdb" ]] || { echo "review-live: no PostgreSQL in $pgbin, so set PG_BIN" >&2; exit 2; }

# Under /tmp, since a socket's path must fit in 104 bytes.
place="$(mktemp -d /tmp/mrl.XXXXXX)"
started=""
cleanup() {
  [[ -n "$started" ]] && "$pgbin/pg_ctl" -D "$place/pg" -m immediate -w stop > /dev/null 2>&1
  rm -rf "$place"
}
trap cleanup EXIT

"$pgbin/initdb" -D "$place/pg" -U margin --auth=trust -E UTF8 > "$place/initdb.log" 2>&1 || { echo "review-live: initdb failed" >&2; exit 2; }
# Autovacuum is off so that no ANALYZE runs but the ones written here, and no worker shares a query, so a plan has one shape.
printf "listen_addresses = ''\nunix_socket_directories = '%s'\nautovacuum = off\nmax_parallel_workers_per_gather = 0\n" "$place" >> "$place/pg/postgresql.conf"
"$pgbin/pg_ctl" -D "$place/pg" -l "$place/pg.log" -w start > /dev/null 2>&1 || { echo "review-live: PostgreSQL did not start" >&2; exit 2; }
started=1
pg() { "$pgbin/psql" -h "$place" -U margin -v ON_ERROR_STOP=1 -q "$@"; }
echo "review-live: PostgreSQL $(pg -d postgres -Atc 'show server_version')"

failed=0
rules=0
count=0
# Runs every check of rule $1 in database $2 and expects rows ("some") or none ("none").
checks() {
  local rule="$1" database="$2" want="$3" seen=0 file out rows
  for file in "$dir/$rule".*.check.sql; do
    [[ -e "$file" ]] || continue
    seen=$((seen + 1))
    if ! out="$(pg -d "$database" -At -f "$file" 2>&1)"; then
      echo "review-live: FAIL $(basename "$file") on the $4 schema: $(printf '%s' "$out" | head -2 | tr '\n' ' ')"
      failed=1
      continue
    fi
    rows="$(printf '%s' "$out" | grep -c . || true)"
    if [[ "$want" == "some" && "$rows" -eq 0 ]] || [[ "$want" == "none" && "$rows" -ne 0 ]]; then
      echo "review-live: FAIL $(basename "$file") on the $4 schema, rows: $rows, wanted $want: $(printf '%s' "$out" | head -2 | tr '\n' ' ')"
      failed=1
    else
      echo "review-live: pass $(basename "$file") on the $4 schema, rows: $rows"
    fi
  done
  if (( seen == 0 )); then
    echo "review-live: $rule has no check query" >&2
    exit 2
  fi
}

for firing in "$dir"/*.firing.sql; do
  [[ -e "$firing" ]] || continue
  rule="$(basename "$firing" .firing.sql)"
  quiet="$dir/$rule.quiet.sql"
  [[ -e "$quiet" ]] || { echo "review-live: $rule has no quiet schema" >&2; exit 2; }
  rules=$((rules + 1))
  for kind in firing quiet; do
    count=$((count + 1))
    database="d$count"
    if ! out="$(pg -d postgres -c "CREATE DATABASE $database" 2>&1 && pg -d "$database" -f "$dir/$rule.$kind.sql" 2>&1)"; then
      echo "review-live: FAIL $rule.$kind.sql does not load: $(printf '%s' "$out" | head -2 | tr '\n' ' ')"
      failed=1
      continue
    fi
    checks "$rule" "$database" "$([[ $kind == firing ]] && echo some || echo none)" "$kind"
  done
done

if (( rules == 0 )); then
  echo "review-live: $dir holds no rule" >&2
  exit 2
fi

# What the rules' explanations say PostgreSQL does, each tried here. $1 says it, $2 is the SQL and
# $3 is a text its output must hold. An explanation changes only with the claim that backs it.
# psql runs one -c as one transaction, so what a claim builds on is made in a call of its own, and
# a table's read counts are asked for after the session that read it has ended.
setup() { pg -d claims -c "$1" > /dev/null 2>&1 || { echo "review-live: a claim's setup failed: $1" >&2; exit 2; }; }
pg -d postgres -c "CREATE DATABASE claims" > /dev/null 2>&1
claims=0
claim() {
  local out
  claims=$((claims + 1))
  out="$("$pgbin/psql" -h "$place" -U margin -d claims -At -c "$2" 2>&1)"
  if [[ "$out" == *"$3"* ]]; then
    echo "review-live: holds, $1"
  else
    echo "review-live: FAIL the claim that $1: $(printf '%s' "$out" | tail -2 | tr '\n' ' ')"
    failed=1
  fi
}
setup "CREATE TABLE events (name text NOT NULL); INSERT INTO events VALUES ('a'); CREATE PUBLICATION p FOR TABLE events;"
claim "a table with no key refuses updates once it is published" "UPDATE events SET name = 'b';" 'cannot update table "events" because it does not have a replica identity and publishes updates'
claim "and refuses deletes" "DELETE FROM events;" 'cannot delete from table "events" because it does not have a replica identity and publishes deletes'
claim "another table can reference a table with a unique constraint and no primary key" \
  "CREATE TABLE codes (code text UNIQUE); CREATE TABLE uses (code text REFERENCES codes (code)); SELECT 'made';" "made"
claim "and cannot reference one with neither" \
  "CREATE TABLE bare (code text); CREATE TABLE points (code text REFERENCES bare (code));" 'there is no unique constraint matching given keys for referenced table "bare"'
claim "a unique column takes two nulls" "CREATE TABLE u (email text UNIQUE); INSERT INTO u VALUES (NULL), (NULL); SELECT 'rows ' || count(*) FROM u;" "rows 2"
claim "NULLS NOT DISTINCT refuses the second" "CREATE TABLE d (email text UNIQUE NULLS NOT DISTINCT); INSERT INTO d VALUES (NULL); INSERT INTO d VALUES (NULL);" "Key (email)=(null) already exists."
claim "PostgreSQL makes no index for a foreign key's own columns" \
  "CREATE TABLE users (id bigint PRIMARY KEY); CREATE TABLE orders (id bigint PRIMARY KEY, user_id bigint NOT NULL REFERENCES users (id)); SELECT 'indexes ' || string_agg(indexname, ',' ORDER BY indexname) FROM pg_indexes WHERE tablename IN ('users', 'orders');" \
  "indexes orders_pkey,users_pkey"
reads="SELECT 'read ' || seq_scan || ' whole, ' || coalesce(idx_scan, 0) || ' by index' FROM pg_stat_user_tables WHERE relname = 'orders';"
setup "INSERT INTO users SELECT g FROM generate_series(1, 1000) g; INSERT INTO orders SELECT g, 1 + g % 999 FROM generate_series(1, 20000) g; ANALYZE;"
setup "SELECT pg_stat_reset();"
setup "DELETE FROM users WHERE id = 1000;"
claim "a delete in the referenced table reads the whole referencing table" "$reads" "read 1 whole, 0 by index"
setup "CREATE INDEX idx_orders_user_id ON orders (user_id); INSERT INTO users VALUES (1000);"
setup "SELECT pg_stat_reset();"
setup "DELETE FROM users WHERE id = 1000;"
claim "and reads the index once there is one" "$reads" "read 0 whole, 1 by index"
claim "one delete at the top of a cascading chain empties every table below" \
  "CREATE TABLE a (id int PRIMARY KEY); CREATE TABLE b (id int PRIMARY KEY, a_id int REFERENCES a ON DELETE CASCADE); CREATE TABLE c (id int PRIMARY KEY, b_id int REFERENCES b ON DELETE CASCADE); CREATE TABLE e (id int PRIMARY KEY, c_id int REFERENCES c ON DELETE CASCADE); INSERT INTO a VALUES (1); INSERT INTO b VALUES (1, 1); INSERT INTO c VALUES (1, 1); INSERT INTO e VALUES (1, 1); DELETE FROM a; SELECT 'left ' || (SELECT count(*) FROM b) + (SELECT count(*) FROM c) + (SELECT count(*) FROM e);" "left 0"
claim "a join between uuid and bigint is refused until one side is cast" \
  "CREATE TABLE o (user_id uuid); CREATE TABLE l (user_id bigint); SELECT count(*) FROM o JOIN l ON o.user_id = l.user_id;" "You might need to add explicit type casts."
claim "and so is a foreign key between them" "CREATE TABLE p (id uuid PRIMARY KEY); CREATE TABLE q (p_id bigint REFERENCES p (id));" "are of incompatible types: bigint and uuid."

# What the rules over queries say (M23.2).
setup "CREATE TABLE mail (email text); INSERT INTO mail VALUES (NULL), ('a');"
claim "= NULL finds no row, even the one that holds null" "SELECT 'rows ' || count(*) FROM mail WHERE email = NULL;" "rows 0"
claim "<> NULL finds no row, even the one that holds a value" "SELECT 'rows ' || count(*) FROM mail WHERE email <> NULL;" "rows 0"
claim "IS NULL finds the one" "SELECT 'rows ' || count(*) FROM mail WHERE email IS NULL;" "rows 1"
setup "CREATE TABLE people (id int); INSERT INTO people VALUES (1); CREATE TABLE taken (person_id int); INSERT INTO taken VALUES (2);"
claim "NOT IN finds the row while the subquery holds no null" "SELECT 'rows ' || count(*) FROM people WHERE id NOT IN (SELECT person_id FROM taken);" "rows 1"
setup "INSERT INTO taken VALUES (NULL);"
claim "and finds none once it holds one" "SELECT 'rows ' || count(*) FROM people WHERE id NOT IN (SELECT person_id FROM taken);" "rows 0"
claim "NOT EXISTS still finds it" "SELECT 'rows ' || count(*) FROM people p WHERE NOT EXISTS (SELECT 1 FROM taken t WHERE t.person_id = p.id);" "rows 1"
claim "and so does NOT IN over the rows that are not null" "SELECT 'rows ' || count(*) FROM people WHERE id NOT IN (SELECT person_id FROM taken WHERE person_id IS NOT NULL);" "rows 1"
setup "CREATE TABLE line (id int, n int); INSERT INTO line VALUES (1, 0), (2, 0), (3, 0);"
claim "LIMIT 1 with no ORDER BY gives the first row made" "SELECT 'first ' || id FROM line LIMIT 1;" "first 1"
setup "UPDATE line SET n = 1 WHERE id = 1;"
claim "and another row after an update that changed no key" "SELECT 'first ' || id FROM line LIMIT 1;" "first 2"
visits="SELECT 'read ' || seq_scan || ' whole, ' || coalesce(idx_scan, 0) || ' by index' FROM pg_stat_user_tables WHERE relname = 'visits';"
setup "CREATE TABLE visits (id int, who int); INSERT INTO visits SELECT g, g % 5000 FROM generate_series(1, 20000) g; ANALYZE visits;"
setup "SELECT pg_stat_reset();"
setup "SELECT count(*) FROM visits WHERE who = 7;"
claim "a filter on a column with no index reads the whole table" "$visits" "read 1 whole, 0 by index"
setup "CREATE INDEX idx_visits_who ON visits (who);"
setup "SELECT pg_stat_reset();"
setup "SELECT count(*) FROM visits WHERE who = 7;"
claim "and goes by the index once there is one" "$visits" "read 0 whole, 1 by index"
few="SELECT 'read ' || seq_scan || ' whole, ' || coalesce(idx_scan, 0) || ' by index' FROM pg_stat_user_tables WHERE relname = 'few';"
setup "CREATE TABLE few (id int, who int); INSERT INTO few VALUES (1, 1), (2, 2), (3, 3); CREATE INDEX idx_few_who ON few (who); ANALYZE few;"
setup "SELECT pg_stat_reset();"
setup "SELECT count(*) FROM few WHERE who = 2;"
claim "a table of three rows is read whole though it has the index" "$few" "read 1 whole, 0 by index"
# What Read Table Sizes and Run Plan rest on (M23.8). The page's own statements meet a server in
# make db-test, and these are the facts its words and its refusals state.
held="SELECT 'rows ' || reltuples::bigint FROM pg_class WHERE oid = 'sized'::regclass;"
setup "CREATE TABLE sized (id int, who int); INSERT INTO sized SELECT g, g FROM generate_series(1, 5000) g;"
claim "a table PostgreSQL has not analyzed has -1 for its rows" "$held" "rows -1"
setup "ANALYZE sized;"
claim "and the number of its rows once it has" "$held" "rows 5000"
claim "to_regclass gives nothing for a table that is not there, and no error" "SELECT 'found ' || count(*) FROM (VALUES (to_regclass('not_there'))) AS t (id) JOIN pg_class c ON c.oid = t.id;" "found 0"
claim "a plain EXPLAIN of an UPDATE gives its plan in a read-only transaction" "BEGIN TRANSACTION READ ONLY; EXPLAIN (FORMAT JSON) UPDATE sized SET who = 0; ROLLBACK;" '"Node Type": "ModifyTable"'
claim "and it changed no row" "SELECT 'changed ' || count(*) FROM sized WHERE who = 0;" "changed 0"
claim "EXPLAIN ANALYZE of an UPDATE is refused in a read-only transaction" "BEGIN TRANSACTION READ ONLY; EXPLAIN (ANALYZE, FORMAT JSON) UPDATE sized SET who = 0;" "cannot execute UPDATE in a read-only transaction"
claim "and EXPLAIN ANALYZE of a SELECT runs there and counts its rows" "BEGIN TRANSACTION READ ONLY; EXPLAIN (ANALYZE, FORMAT JSON) SELECT count(*) FROM sized; ROLLBACK;" '"Actual Rows"'
claim "outside one, EXPLAIN ANALYZE of an UPDATE changes the rows" "EXPLAIN (ANALYZE, FORMAT JSON) UPDATE sized SET who = -1 WHERE id = 1; SELECT 'changed ' || count(*) FROM sized WHERE who = -1;" "changed 1"
claim "a statement after an EXPLAIN's semicolon runs as itself" "EXPLAIN (FORMAT JSON) SELECT 1; SELECT 'ran ' || 2;" "ran 2"
claim "EXPLAIN of an EXPLAIN is a syntax error" "EXPLAIN (FORMAT JSON) EXPLAIN SELECT 1;" 'syntax error at or near "EXPLAIN"'
# What the cascade rule's explanation says of the other two actions and of the transaction, which
# the critic's review of M23 found untried.
setup "CREATE TABLE top (id int PRIMARY KEY); CREATE TABLE held (id int PRIMARY KEY, top int REFERENCES top (id) ON DELETE RESTRICT); CREATE TABLE loose (id int PRIMARY KEY, top int REFERENCES top (id) ON DELETE SET NULL); CREATE TABLE falls (id int PRIMARY KEY, top int REFERENCES top (id) ON DELETE CASCADE);"
setup "INSERT INTO top VALUES (1), (2), (3); INSERT INTO held VALUES (1, 1); INSERT INTO loose VALUES (1, 2); INSERT INTO falls VALUES (1, 3);"
claim "ON DELETE RESTRICT refuses the delete while a row still points at it" "DELETE FROM top WHERE id = 1;" 'on table "held"'
claim "ON DELETE SET NULL keeps the row and empties its key" "DELETE FROM top WHERE id = 2; SELECT 'kept ' || count(*) FROM loose WHERE top IS NULL;" "kept 1"
claim "a cascade's deletes are in the delete's own transaction, so a rollback brings them back" "BEGIN; DELETE FROM top WHERE id = 3; ROLLBACK; SELECT 'back ' || count(*) FROM falls;" "back 1"
# What the rules over plans read and say (M23.3). The five plans the kept fixtures were are taken
# again into $dir/plans, and make review-live then runs the rules over them.
pg -d postgres -c "CREATE DATABASE plans" > /dev/null 2>&1
plans() { "$pgbin/psql" -h "$place" -U margin -d plans -At -c "$1" 2>&1; }
mkdir -p "$dir/plans"
plans "CREATE TABLE orders (id bigint PRIMARY KEY, user_id bigint NOT NULL, region int NOT NULL, zone int NOT NULL, note text); INSERT INTO orders SELECT g, g % 5000, g % 100, g % 100, repeat('x', 40) FROM generate_series(1, 100000) g; ANALYZE orders;" > /dev/null
plans "EXPLAIN (ANALYZE, FORMAT JSON) SELECT id FROM orders WHERE region = 1 AND zone = 1;" > "$dir/plans/estimate.json"
plans "SET work_mem = '64kB'; EXPLAIN (ANALYZE, FORMAT JSON) SELECT id, note FROM orders ORDER BY note, id;" | grep -v '^SET$' > "$dir/plans/sort.json"
plans "SET work_mem = '64MB'; EXPLAIN (ANALYZE, FORMAT JSON) SELECT id, note FROM orders ORDER BY note, id;" | grep -v '^SET$' > "$dir/plans/sort-memory.json"
plans "EXPLAIN (FORMAT JSON) SELECT id FROM orders WHERE user_id = 7;" > "$dir/plans/plain.json"
plans "EXPLAIN (ANALYZE, FORMAT JSON) SELECT id FROM orders WHERE id = 7;" > "$dir/plans/index.json"
# The sort rule's explanation says a sort that does not fit is merged from temporary files.
grep -q '"Sort Method": "external merge"' "$dir/plans/sort.json" && echo "review-live: holds, a sort that does not fit in work_mem is an external merge" || { echo "review-live: FAIL the claim that a sort that does not fit in work_mem is an external merge"; failed=1; }
grep -q '"Sort Space Type": "Disk"' "$dir/plans/sort.json" && echo "review-live: holds, and it is written to disk" || { echo "review-live: FAIL the claim that such a sort is written to disk"; failed=1; }
claims=$((claims + 2))
for plan in estimate sort sort-memory plain index; do
  grep -q '"Node Type"' "$dir/plans/$plan.json" || { echo "review-live: FAIL no plan came for $plan: $(head -2 "$dir/plans/$plan.json" | tr '\n' ' ')"; failed=1; }
done
# The claims below ask a plan for one of its numbers, through a function that explains a query.
plans "CREATE FUNCTION planned(query text) RETURNS numeric LANGUAGE plpgsql AS \$\$ DECLARE plan json; BEGIN EXECUTE 'EXPLAIN (FORMAT JSON) ' || query INTO plan; RETURN (plan->0->'Plan'->>'Plan Rows')::numeric; END \$\$; CREATE FUNCTION sorted(query text) RETURNS text LANGUAGE plpgsql AS \$\$ DECLARE plan json; BEGIN EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' || query INTO plan; RETURN (plan->0->'Plan'->>'Sort Space Type') || ', temp files ' || CASE WHEN (plan->0->'Plan'->>'Temp Written Blocks')::int > 0 THEN 'written' ELSE 'not written' END; END \$\$;" > /dev/null
planclaim() {
  local out
  claims=$((claims + 1))
  out="$(plans "$2")"
  if [[ "$out" == *"$3"* ]]; then
    echo "review-live: holds, $1"
  else
    echo "review-live: FAIL the claim that $1: $(printf '%s' "$out" | tail -2 | tr '\n' ' ')"
    failed=1
  fi
}
both="SELECT CASE WHEN planned('SELECT id FROM orders WHERE region = 1 AND zone = 1') BETWEEN 500 AND 2000 THEN 'near 1000' ELSE 'far from 1000' END;"
planclaim "two columns that move together are planned as if they did not, and 1000 rows are planned as far fewer" "$both" "far from 1000"
plans "CREATE STATISTICS orders_region_zone (dependencies) ON region, zone FROM orders; ANALYZE orders;" > /dev/null
planclaim "CREATE STATISTICS brings the plan near the real number" "$both" "near 1000"
plans "CREATE TABLE fresh AS SELECT g AS id, 1 AS one FROM generate_series(1, 50000) g;" > /dev/null
ones="SELECT CASE WHEN planned('SELECT id FROM fresh WHERE one = 1') BETWEEN 25000 AND 100000 THEN 'near 50000' ELSE 'far from 50000' END;"
planclaim "a table with no statistics yet is planned far from its real rows" "$ones" "far from 50000"
plans "ANALYZE fresh;" > /dev/null
planclaim "ANALYZE brings the plan near them" "$ones" "near 50000"
planclaim "a sort that does not fit in work_mem goes to temporary files" "SET work_mem = '64kB'; SELECT sorted('SELECT id, note FROM orders ORDER BY note, id');" "Disk, temp files written"
planclaim "and with more work_mem the same sort stays in memory" "SET work_mem = '64MB'; SELECT sorted('SELECT id, note FROM orders ORDER BY note, id');" "Memory, temp files not written"

echo "review-live: $rules schemas and $claims claims, $([[ $failed -eq 0 ]] && echo "every check gave rows where it should and none where it should not, and every claim holds" || echo "some failed")"
exit $failed
