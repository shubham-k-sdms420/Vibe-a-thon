#!/usr/bin/env bash
# Stop anything left running on Tablekeeper's ports.
for port in 8787 5173; do
  pids=$(lsof -ti:$port 2>/dev/null || true)
  if [ -n "$pids" ]; then echo "$pids" | xargs -r kill && echo "stopped :$port"; fi
done
