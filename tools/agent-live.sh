#!/bin/bash
# The real Debug app, the real helper, and a real claude and codex against a temp notes folder, with
# no panel on screen. Margin shows only its status item. Asks each agent one small question, which
# spends a little of that agent's usage. Writes nothing to any agent's config.
set -euo pipefail
cd "$(dirname "$0")/.."
log=build/agent-live-build.log
mkdir -p build
xcodegen generate --quiet
if ! xcodebuild -project Margin.xcodeproj -scheme Margin -destination 'platform=macOS' -derivedDataPath build/DerivedData -configuration Debug build > "$log" 2>&1; then
  tail -20 "$log" >&2
  echo "agent-live: the build failed, see $log" >&2
  exit 1
fi
bundle="$PWD/build/DerivedData/Build/Products/Debug/Margin.app"
helper="$bundle/Contents/Helpers/margin"

notes="$(mktemp -d -t margin-agent-notes)"
place="$(mktemp -d -t margin-agent)"
socket="$place/agent.sock"
pid=""
cleanup() {
  if [ -n "$pid" ]; then kill "$pid" 2> /dev/null || true; fi
  rm -rf "$notes" "$place"
}
trap cleanup EXIT

printf '# Pricing plan\n\nThe launch moves to May.\n\n## Tiers\n\nThree tiers.\n' > "$notes/Plan.md"
printf -- '---\nai: false\n---\n\nThe launch code is 4471.\n' > "$notes/Private.md"

"$bundle/Contents/MacOS/Margin" -MarginNotesRoot "$notes" -MarginAgentSocket "$socket" > "$place/margin.log" 2>&1 &
pid=$!
for _ in $(seq 1 150); do [ -S "$socket" ] && break; sleep 0.1; done
[ -S "$socket" ] || { echo "agent-live: no socket after 15 s" >&2; exit 1; }
export MARGIN_AGENT_SOCKET="$socket" MARGIN_AGENT_NO_LAUNCH=1

failed=0
pass() { echo "ok    $1"; }
miss() { echo "FAIL  $1: $2"; failed=1; }

# Passes when the command's output and exit status are what the check names.
expect() {
  local label="$1" status="$2" wanted="$3" unwanted="$4"; shift 4
  local output code=0
  output="$("$@" 2>&1)" || code=$?
  if [ "$code" != "$status" ]; then miss "$label" "exit $code, $output"
  elif [[ "$output" != *"$wanted"* ]]; then miss "$label" "no \"$wanted\" in $output"
  elif [ -n "$unwanted" ] && [[ "$output" == *"$unwanted"* ]]; then miss "$label" "\"$unwanted\" in $output"
  else pass "$label"; fi
}

# Runs a command for at most $1 seconds, since macOS has no timeout command.
limited() {
  local limit="$1"; shift
  "$@" &
  local job=$!
  ( sleep "$limit"; kill "$job" 2> /dev/null ) > /dev/null 2>&1 &
  local watcher=$!
  local code=0
  wait "$job" || code=$?
  kill "$watcher" 2> /dev/null || true
  return "$code"
}

mode="$(stat -f %Lp "$socket")"
[ "$mode" = 600 ] && pass "socket mode 600" || miss "socket mode" "$mode"

listeners="$(/usr/sbin/lsof -nP -a -p "$pid" -iTCP -sTCP:LISTEN || true)"
[ -z "$listeners" ] && pass "Margin holds no TCP listener" || miss "TCP listener" "$listeners"

found=0
for _ in $(seq 1 100); do
  if "$helper" search launch 2> /dev/null | grep -q Plan.md; then found=1; break; fi
  sleep 0.1
done
[ "$found" = 1 ] && pass "margin search finds Plan.md" || miss "margin search" "Plan.md never appeared"

before="$(shasum -a 256 "$notes/Plan.md")"
expect "margin list leaves out the ai: false note" 0 Plan.md Private "$helper" list
expect "margin search leaves out the ai: false note" 0 Plan.md Private "$helper" search launch
expect "margin read" 0 "The launch moves to May." "" "$helper" read Plan.md
expect "margin read answers as for a missing note" 1 "No note at Private.md" 4471 "$helper" read Private.md
expect "margin outline" 0 Tiers "" "$helper" outline Plan.md
expect "margin propose" 0 "nothing changes until they accept" "" "$helper" propose Plan.md --find May --replace June --why "The date moved"
expect "margin propose answers stale" 1 "stale:" "" "$helper" propose Plan.md --find August --replace June --why "No such text"
[ "$before" = "$(shasum -a 256 "$notes/Plan.md")" ] && pass "Plan.md is byte-identical after a proposal" || miss "proposal" "Plan.md changed"

ask='Use the margin read_note tool to read Plan.md, then answer with only the month its first paragraph names.'
if command -v claude > /dev/null; then
  printf '{"mcpServers":{"margin":{"command":"%s","args":["mcp"],"env":{"MARGIN_AGENT_SOCKET":"%s","MARGIN_AGENT_NO_LAUNCH":"1"}}}}' "$helper" "$socket" > "$place/mcp.json"
  expect "a real claude reads a note" 0 May "" limited 120 claude -p "$ask" --model haiku --mcp-config "$place/mcp.json" --strict-mcp-config --allowedTools mcp__margin__read_note
else
  miss "claude" "not installed"
fi
if command -v codex > /dev/null; then
  expect "a real codex reads a note" 0 May "" limited 180 codex exec --skip-git-repo-check -c "mcp_servers.margin.command=\"$helper\"" -c 'mcp_servers.margin.args=["mcp"]' -c "mcp_servers.margin.env={MARGIN_AGENT_SOCKET=\"$socket\",MARGIN_AGENT_NO_LAUNCH=\"1\"}" "$ask"
else
  miss "codex" "not installed"
fi
[ "$before" = "$(shasum -a 256 "$notes/Plan.md")" ] && pass "Plan.md is byte-identical after the agents" || miss "agents" "Plan.md changed"

exit "$failed"
