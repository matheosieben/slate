#!/bin/zsh
# Stops the Slate dev server on port 7400 – only if it really is this project's Vite process.
SLATE_DIR="${0:A:h:h}"
stopped=0
for pid in $(lsof -ti tcp:7400 -sTCP:LISTEN 2>/dev/null); do
  cwd=$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')
  if [[ "$cwd" == "$SLATE_DIR" ]]; then
    kill "$pid" && stopped=1
  else
    echo "Port 7400 belongs to another process ($pid, $cwd) – not stopped."
  fi
done
(( stopped )) && echo "Slate stopped." || echo "Slate was not running."
