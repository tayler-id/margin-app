#!/bin/bash
# M10.2: the probes that need no panel on screen. Builds the Perf configuration and writes four
# rows to build/perf/: cold launch (slowest of 10 launches), opening a 10 MB note (slowest of 4),
# idle CPU over 60 s with the corpus indexed, and the footprint of Margin plus its WebContent
# with the corpus indexed and a 1 MB note open. Margin shows only its status item meanwhile.
set -euo pipefail
cd "$(dirname "$0")/.."
NODE="${NODE:-$HOME/.local/node/bin/node}"
mkdir -p build/perf build/perf/raw
log=build/perf-app-build.log
app="$PWD/build/DerivedData/Build/Products/Perf/Margin.app/Contents/MacOS/Margin"

xcodegen generate --quiet
if ! xcodebuild -project Margin.xcodeproj -scheme Margin -destination 'platform=macOS' -derivedDataPath build/DerivedData \
  "MARGIN_GIT_SHA=$(tools/git-sha.sh)" -configuration Perf build > "$log" 2>&1; then
  tail -20 "$log" >&2
  echo "perf-app: the Perf build failed, see $log" >&2
  exit 1
fi

# Runs Margin with the given arguments until it quits by itself, or kills it after $1 seconds.
run_until_quit() {
  local limit="$1"; shift
  "$app" "$@" &
  local pid=$!
  for _ in $(seq 1 $(( limit * 10 ))); do kill -0 "$pid" 2> /dev/null || break; sleep 0.1; done
  if kill -0 "$pid" 2> /dev/null; then kill "$pid"; echo "perf-app: Margin did not quit within ${limit} s" >&2; return 1; fi
  wait "$pid" || true
}

# Writes a result row: metric, value, unit, stat, note.
row() {
  "$NODE" -e 'const [file, metric, value, unit, stat, note] = process.argv.slice(1); require("fs").writeFileSync(file, JSON.stringify({ metric, value: Number(value), unit, stat, ...(note ? { note } : {}) }, null, 2) + "\n");' "$@"
}

echo "perf-app: cold launch, 10 runs"
for i in $(seq 1 10); do
  rm -f "build/perf/raw/launch-$i.json"
  run_until_quit 30 -MarginLaunchProbe "$PWD/build/perf/raw/launch-$i.json" -MarginNotesRoot "$(mktemp -d -t margin-notes)"
done
read -r slowest median < <("$NODE" -e '
  const ms = [...Array(10).keys()].map((i) => JSON.parse(require("fs").readFileSync(`build/perf/raw/launch-${i + 1}.json`, "utf8")).ms).sort((a, b) => a - b);
  console.log(Math.round(ms[9]), Math.round((ms[4] + ms[5]) / 2));')
row build/perf/cold-launch.json "Cold launch to panel-ready" "$slowest" ms "slowest of 10 launches" "median ${median} ms"

echo "perf-app: opening 10 MB notes"
large="$(mktemp -d -t margin-large)"
"$NODE" -e '
  const fs = require("fs");
  const [dir] = process.argv.slice(1);
  const paragraph = (i) => `## Section ${i}\n\nPlain words in a long note, with *emphasis*, \`code\` and a [link](https://example.com) on line ${i}.\n\n- an item\n- another item\n\n`;
  let text = "";
  for (let i = 0; text.length < 10 * 1024 * 1024; i += 1) text += paragraph(i);
  for (let n = 1; n <= 5; n += 1) fs.writeFileSync(`${dir}/Large ${n}.md`, text);' "$large"
rm -f build/perf/raw/open.json
run_until_quit 120 -MarginOpenProbe "$PWD/build/perf/raw/open.json" -MarginNotesRoot "$large"
read -r slowest opens < <("$NODE" -e '
  const { opens, bytes } = JSON.parse(require("fs").readFileSync("build/perf/raw/open.json", "utf8"));
  if (opens.length !== 4) throw new Error(`opened ${opens.length} notes, not 4`);
  console.log(Math.round(Math.max(...opens)), opens.map(Math.round).join(" "));')
row build/perf/open-10mb.json "Open a 10 MB note" "$slowest" ms "slowest of 4, after launch settles" "opens ${opens} ms"

echo "perf-app: idle CPU and memory with the corpus indexed"
corpus="$("$NODE" tools/corpus.mjs | tail -1)"
"$NODE" -e '
  const fs = require("fs");
  let text = "";
  for (let i = 0; text.length < 1024 * 1024; i += 1) text += `Line ${i} of a one megabyte note, plain words and a few more.\n`;
  fs.writeFileSync(`${process.argv[1]}/Megabyte.md`, text);' "$corpus"
cpu_seconds() { ps -o time= -p "$1" | awk -F'[:.]' '{ if (NF == 3) print $1 * 60 + $2 + $3 / 100; else print $1 * 3600 + $2 * 60 + $3 + $4 / 100 }'; }
footprint_mb() { footprint -p "$1" 2> /dev/null | awk '/Footprint:/ { for (i = 1; i <= NF; i++) if ($i == "Footprint:") { v = $(i + 1); u = $(i + 2); if (u == "KB") v /= 1024; if (u == "GB") v *= 1024; print v; exit } }'; }

# Memory moved by tens of megabytes between runs of the same code, so it is measured
# MEMORY_RUNS times, 3 by default, each in a fresh launch, and the row shows every run and
# keeps the largest. The first launch also measures idle CPU.
runs="${MEMORY_RUNS:-3}"
largest=0
readings=""
for run in $(seq 1 "$runs"); do
  rm -f build/perf/raw/webpid.txt
  "$app" -MarginNotesRoot "$corpus" -MarginOpen "Megabyte.md" -MarginWebPID "$PWD/build/perf/raw/webpid.txt" &
  pid=$!
  sleep 20
  start="$(cpu_seconds "$pid")"
  sleep 60
  end="$(cpu_seconds "$pid")"
  if [[ "$run" == 1 ]]; then
    idle="$("$NODE" -e 'console.log(((process.argv[2] - process.argv[1]) / 60 * 100).toFixed(3))' "$start" "$end")"
    row build/perf/idle-cpu.json "Idle CPU, panel hidden" "$idle" % "average over 60 s" "CPU time ${start} s to ${end} s"
  fi
  # Margin names its own WebContent process. Counting every WebContent that started meanwhile
  # also counted other apps' pages (M12.1).
  webcontent="$(cat build/perf/raw/webpid.txt 2> /dev/null || true)"
  if ! [[ "$webcontent" =~ ^[1-9][0-9]*$ ]]; then
    kill "$pid"
    echo "perf-app: Margin did not report its WebContent process id" >&2
    exit 1
  fi
  margin="$(footprint_mb "$pid")"
  web="$(footprint_mb "$webcontent")"
  kill "$pid"
  wait "$pid" 2> /dev/null || true
  if [[ -z "$margin" || -z "$web" ]]; then
    echo "perf-app: no footprint for Margin $pid or WebContent $webcontent" >&2
    exit 1
  fi
  total="$("$NODE" -e 'console.log((Number(process.argv[1]) + Number(process.argv[2])).toFixed(1))' "$margin" "$web")"
  echo "perf-app: memory run $run: ${total} MB, Margin ${margin} MB, WebContent ${web} MB"
  readings="${readings}${readings:+, }${total}"
  if "$NODE" -e 'process.exit(Number(process.argv[1]) > Number(process.argv[2]) ? 0 : 1)' "$total" "$largest"; then
    largest="$total"
    detail="Margin ${margin} MB, WebContent ${web} MB"
  fi
done
row build/perf/memory.json "Memory, app plus WebContent, corpus indexed, 1 MB note open" "$largest" MB "physical footprint, largest of $runs runs" "runs ${readings} MB; largest run ${detail}"

# M27.12: the same note size with a real 1,000-row result under its first block. A SQLite file the
# isolated run holds as the probe connection answers a recursive query, and the log says how many
# rows reached the page and how many its table drew.
echo "perf-app: memory with a 1,000-row result open"
probe="$(mktemp -d -t margin-probe)"
/usr/bin/sqlite3 "$probe/probe.db" "CREATE TABLE made (a); DROP TABLE made;"
"$NODE" -e '
  const fs = require("fs");
  let text = "---\nconnection: probe\n---\n\n```sql\nWITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < 1000) SELECT x AS id, \x27Row number \x27 || x AS title, \x272026-11-07 12:00:00\x27 AS made, x * 7 % 100 AS score FROM n;\n```\n\n";
  for (let i = 0; text.length < 1024 * 1024; i += 1) text += `Line ${i} of a one megabyte note, plain words and a few more.\n`;
  fs.writeFileSync(`${process.argv[1]}/Result.md`, text);' "$corpus"
largest=0
readings=""
for run in $(seq 1 "$runs"); do
  rm -f build/perf/raw/webpid.txt build/perf/raw/query-log.txt
  "$app" -MarginNotesRoot "$corpus" -MarginOpen "Result.md" -MarginWebPID "$PWD/build/perf/raw/webpid.txt" -MarginDatabase "$probe/probe.db" -MarginRunQuery "WITH RECURSIVE" -MarginQueryLog "$PWD/build/perf/raw/query-log.txt" &
  pid=$!
  sleep 80
  webcontent="$(cat build/perf/raw/webpid.txt 2> /dev/null || true)"
  shown="$(tr '\n' ' ' < build/perf/raw/query-log.txt 2> /dev/null || true)"
  if ! [[ "$webcontent" =~ ^[1-9][0-9]*$ ]] || ! [[ "$shown" == "rows 1000 "* ]]; then
    kill "$pid"
    echo "perf-app: the result run did not show 1,000 rows (log: ${shown:-none})" >&2
    exit 1
  fi
  margin="$(footprint_mb "$pid")"
  web="$(footprint_mb "$webcontent")"
  kill "$pid"
  wait "$pid" 2> /dev/null || true
  if [[ -z "$margin" || -z "$web" ]]; then
    echo "perf-app: no footprint for Margin $pid or WebContent $webcontent" >&2
    exit 1
  fi
  total="$("$NODE" -e 'console.log((Number(process.argv[1]) + Number(process.argv[2])).toFixed(1))' "$margin" "$web")"
  echo "perf-app: result run $run: ${total} MB, Margin ${margin} MB, WebContent ${web} MB, ${shown}"
  readings="${readings}${readings:+, }${total}"
  if "$NODE" -e 'process.exit(Number(process.argv[1]) > Number(process.argv[2]) ? 0 : 1)' "$total" "$largest"; then
    largest="$total"
    detail="Margin ${margin} MB, WebContent ${web} MB, ${shown% }"
  fi
done
row build/perf/memory-result.json "Memory, app plus WebContent, corpus indexed, 1 MB note with a 1,000-row result" "$largest" MB "physical footprint, largest of $runs runs" "runs ${readings} MB; largest run ${detail}"
rm -rf "$probe"
rm -rf "$large" "$corpus"
cat build/perf/cold-launch.json build/perf/open-10mb.json build/perf/idle-cpu.json build/perf/memory.json build/perf/memory-result.json
