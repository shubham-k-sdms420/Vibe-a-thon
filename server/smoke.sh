#!/usr/bin/env bash
# End-to-end checks against a running floor API. Usage: ./smoke.sh
API=${API:-http://localhost:8787}
pass=0; fail=0

check() { # name expected_status method path [body]
  local name="$1" want="$2" method="$3" path="$4" body="${5:-}"
  local got
  if [ -n "$body" ]; then
    got=$(curl -s -o /tmp/smoke.out -w '%{http_code}' -X "$method" "$API$path" \
          -H 'content-type: application/json' -d "$body")
  else
    got=$(curl -s -o /tmp/smoke.out -w '%{http_code}' -X "$method" "$API$path")
  fi
  if [ "$got" = "$want" ]; then
    printf '  ok    %-46s %s\n' "$name" "$got"; pass=$((pass+1))
  else
    printf '  FAIL  %-46s want %s got %s: %s\n' "$name" "$want" "$got" "$(head -c 120 /tmp/smoke.out)"
    fail=$((fail+1))
  fi
}

curl -s -X POST "$API/api/reset" >/dev/null
WAIT_ID=$(curl -s "$API/api/state" | jq -r '.waitlist[]|select(.party.name=="Thomas")|.id')
GUPTA_ID=$(curl -s "$API/api/state" | jq -r '.waitlist[]|select(.party.name=="Gupta")|.id')

echo "reads"
check "state returns the floor"            200 GET  /api/state

echo "validation"
check "seat with no body"                  400 POST /api/seat '{}'
check "seat with unknown party"            404 POST /api/seat '{"entryId":"nope","tableIds":["M2"],"now":1160}'
check "seat with empty tableIds"           400 POST /api/seat "{\"entryId\":\"$WAIT_ID\",\"tableIds\":[],\"now\":1160}"
check "seat with silly clock"              400 POST /api/seat "{\"entryId\":\"$WAIT_ID\",\"tableIds\":[\"M2\"],\"now\":99999}"
check "walk-in with no party"              400 POST /api/waitlist '{"now":1160}'
check "walk-in with zero guests"           400 POST /api/waitlist '{"party":{"name":"X","size":0},"now":1160}'
check "walk-in with 500 guests"            400 POST /api/waitlist '{"party":{"name":"X","size":500},"now":1160}'
check "booking with bad time"              400 POST /api/reservations '{"party":{"name":"X","size":2},"time":"soon"}'
check "clear a table that is already free" 404 POST /api/clear '{"seatingId":"ghost"}'
check "no-show on a booking that is gone"  404 POST /api/reservations/ghost/noshow '{}'

echo "the seating rules"
check "party of 6 refused at a 4-top"      409 POST /api/seat "{\"entryId\":\"$GUPTA_ID\",\"tableIds\":[\"M4\"],\"now\":1160}"
check "table needed by a booking refused"  409 POST /api/seat "{\"entryId\":\"$WAIT_ID\",\"tableIds\":[\"M4\"],\"now\":1160}"
check "a table that genuinely fits works"  200 POST /api/seat "{\"entryId\":\"$WAIT_ID\",\"tableIds\":[\"M2\"],\"now\":1160}"
check "the same party cannot sit twice"    404 POST /api/seat "{\"entryId\":\"$WAIT_ID\",\"tableIds\":[\"M5\"],\"now\":1160}"

echo "writes"
check "add a walk-in"                      200 POST /api/waitlist '{"party":{"name":"Smoke","size":2},"now":1160}'
check "book a table ahead"                 200 POST /api/reservations '{"party":{"name":"Smoke","size":2},"time":1290}'
check "reset the floor"                    200 POST /api/reset '{}'

echo
echo "passed $pass, failed $fail"
[ "$fail" -eq 0 ]
