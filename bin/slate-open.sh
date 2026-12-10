#!/bin/zsh
# Opens Slate: starts the dev server in the background if it isn't running yet, waits until it
# answers, then opens the board in the default browser (or the app given via SLATE_BROWSER).
# Usage: bin/slate-open.sh [board]      e.g. bin/slate-open.sh brand
# SLATE_NO_BROWSER=1 only starts the server (used by the CLI/MCP server when Slate is not running).
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

SLATE_DIR="${0:A:h:h}"
BASE="http://127.0.0.1:7400"
URL="$BASE/?board=${1:-brand}"
LOG="$HOME/Library/Logs/slate-dev.log"

is_up() { curl -s -o /dev/null --max-time 1 "$BASE/" }

if ! is_up; then
  cd "$SLATE_DIR" || exit 1
  echo "--- $(date '+%Y-%m-%d %H:%M:%S') starting Slate" >> "$LOG"
  nohup npm run dev >> "$LOG" 2>&1 < /dev/null &
  disown
  for _ in {1..80}; do
    is_up && break
    sleep 0.25
  done
  if ! is_up; then
    osascript -e "display alert \"Slate startet nicht\" message \"Details im Log: $LOG\"" >/dev/null 2>&1
    exit 1
  fi
fi

if [[ -n "$SLATE_NO_BROWSER" ]]; then
  exit 0
elif [[ -n "$SLATE_BROWSER" ]]; then
  open -a "$SLATE_BROWSER" "$URL"
else
  open "$URL"
fi
