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
