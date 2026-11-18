# Sourced by the scripts that drive the panel. The installed Margin owns margin:// links and the
# global hotkey, so a test run shares neither. It quits through AppleScript, which saves the open
# note, and reopens when the run ends.
installed_margin="/Applications/Margin.app"
installed_margin_quit=""

quit_installed_margin() {
  local tries=0
  pgrep -f "^${installed_margin}/Contents/MacOS/Margin" > /dev/null || return 0
  osascript -e "tell application \"${installed_margin}\" to quit" || return 1
  while pgrep -f "^${installed_margin}/Contents/MacOS/Margin" > /dev/null; do
    tries=$((tries + 1))
    if (( tries > 50 )); then
      echo "the installed Margin did not quit" >&2
      return 1
    fi
    sleep 0.1
  done
  installed_margin_quit=1
}

# The Margin a stopped run leaves behind. Its test's teardown never ran, so it would sit in the
# menu bar until the user quit it. Only a Margin whose executable is this checkout's own Debug
# build is asked to quit, by its process id, so the installed app and every other Margin are left
# alone. E2E_BUILT_MARGIN replaces the executable's path in tests.
quit_built_margin() {
  local built="${E2E_BUILT_MARGIN:-$PWD/build/DerivedData/Build/Products/Debug/Margin.app/Contents/MacOS/Margin}" pid command
  for pid in $(pgrep -x Margin); do
    command="$(ps -o command= -p "$pid" 2> /dev/null || true)"
    if [[ "$command" == "$built" || "$command" == "$built "* ]]; then kill "$pid" 2> /dev/null || true; fi
  done
  return 0
}

reopen_installed_margin() {
  if [[ -n "$installed_margin_quit" ]]; then open "$installed_margin"; fi
}

# A run clicks and presses Return wherever the front window is, so a prompt from another app could
# be answered by accident. E2E_PROMPT_CHECK replaces the check in tests.
prompt_check="${E2E_PROMPT_CHECK:-build/security-prompt}"

refuse_under_security_prompt() {
  if [[ -z "${E2E_PROMPT_CHECK:-}" ]]; then
    mkdir -p build
    [[ build/security-prompt -nt tools/security-prompt.swift ]] || swiftc -o build/security-prompt tools/security-prompt.swift
  fi
  local owner
  if owner="$("$prompt_check")"; then
    echo "e2e: ${owner:-a security prompt} is on screen, so nothing that drives the keyboard runs" >&2
    exit 3
  fi
}

# Runs a command and stops it the moment a prompt appears. Exits 3 if it had to.
run_unless_security_prompt() {
  "$@" &
  local run=$!
  local owner
  while kill -0 "$run" 2> /dev/null; do
    if owner="$("$prompt_check")"; then
      pkill -P "$run" 2> /dev/null || true
      kill "$run" 2> /dev/null || true
      pkill -f AppUITests-Runner 2> /dev/null || true
      wait "$run" 2> /dev/null || true
      quit_built_margin
      echo "e2e: stopped, ${owner:-a security prompt} appeared at $(date +%H:%M:%S)" >&2
      exit 3
    fi
    sleep 0.5
  done
  wait "$run"
}
