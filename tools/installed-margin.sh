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
  while kill -0 "$run" 2> /dev/null; do
    if "$prompt_check" > /dev/null; then
      pkill -P "$run" 2> /dev/null || true
      kill "$run" 2> /dev/null || true
      pkill -f AppUITests-Runner 2> /dev/null || true
      wait "$run" 2> /dev/null || true
      echo "e2e: stopped, a security prompt appeared" >&2
      exit 3
    fi
    sleep 0.5
  done
  wait "$run"
}
