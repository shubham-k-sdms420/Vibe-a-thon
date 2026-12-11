#!/usr/bin/env bash
#
# Tablekeeper — one command to run the whole thing.
#   ./start.sh          install if needed, then run the API and the web app
#   ./start.sh --fresh  also wipe the database so the demo floor is clean
#
set -euo pipefail
cd "$(dirname "$0")"

BLUE='\033[36m'; GREEN='\033[32m'; YELLOW='\033[33m'; RED='\033[31m'; OFF='\033[0m'
say() { printf "${BLUE}▸${OFF} %s\n" "$1"; }
ok()  { printf "${GREEN}✓${OFF} %s\n" "$1"; }
warn(){ printf "${YELLOW}!${OFF} %s\n" "$1"; }
die() { printf "${RED}✗${OFF} %s\n" "$1" >&2; exit 1; }

command -v node >/dev/null || die "Node is not installed."
NODE_MAJOR=$(node -p "process.versions.node.split('.')[0]")
[ "$NODE_MAJOR" -ge 20 ] || die "Node 20+ needed, found $(node -v)."
ok "node $(node -v)"

if [ "${1:-}" = "--fresh" ]; then
  rm -f server/floor.db server/floor.db-wal server/floor.db-shm
  ok "database wiped — the floor will reseed on boot"
fi

[ -d server/node_modules ] || { say "installing server deps"; (cd server && npm install --no-audit --no-fund >/dev/null); }
[ -d app/node_modules ]    || { say "installing web deps";    (cd app    && npm install --no-audit --no-fund >/dev/null); }
ok "dependencies ready"

if [ -f .env ] && grep -q '^OPENROUTER_API_KEY=.\+' .env; then
  ok "OpenRouter key found — plain-English intake is on"
else
  warn "no OpenRouter key in .env — everything works except the AI intake box"
  warn "  cp .env.example .env   then paste your key"
fi

# Free the ports, so a half-dead run from last time can't block this one.
for port in 8787 5173; do
  if lsof -ti:$port >/dev/null 2>&1; then
    warn "port $port was busy — freeing it"
    lsof -ti:$port | xargs -r kill 2>/dev/null || true
    sleep 1
  fi
done

cleanup() { printf "\n"; say "shutting down"; kill 0 2>/dev/null || true; }
trap cleanup EXIT INT TERM

say "starting floor api on :8787"
(cd server && npm start) & API_PID=$!

for i in $(seq 1 40); do
  curl -sf http://localhost:8787/api/state >/dev/null 2>&1 && break
  kill -0 $API_PID 2>/dev/null || die "the api died on startup — scroll up for the error"
  sleep 0.5
  [ "$i" = 40 ] && die "api did not come up within 20s"
done
ok "floor api is up"

say "starting web app on :5173"
(cd app && npm run dev) &

sleep 2
printf "\n${GREEN}  Tablekeeper is running${OFF}\n"
printf "  open  ${BLUE}http://localhost:5173${OFF}\n"
printf "  api   http://localhost:8787/api/state\n"
printf "  stop  Ctrl+C\n\n"

wait
