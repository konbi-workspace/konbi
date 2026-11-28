#!/bin/sh
# Browser check of calls (e2e_chat_calls.py): turns the webmail's calls on for the check
# (it opens no port), runs it, turns them off to check that nothing offers a call then, and
# leaves the webmail as the stack is set up. It joins calls in "general" as alice and bob,
# and takes alice's call permissions there away and back. CALLS_URL names the signalling
# address to use (default: the inside one, wss://calls.<domain>:8443).
# Screenshots go to a new folder (below $OUT if set). Usage: sh tests/run_chat_calls.sh
set -eu
cd "$(dirname "$0")/.."
. ./.env
base=${OUT:-/tmp}; mkdir -p "$base"
run=$(mktemp -d "$base/chat-calls.XXXXXX"); chmod 777 "$run"
server() { docker compose exec -T chat-service python - "$@" < tests/chat_help.py; }
ids=$(server prepare | tail -1); CHAT_ALICE_ID=${ids% *}; CHAT_BOB_ID=${ids#* }
CHAT_MARK=m$(date +%s)
export CHAT_ALICE_ID CHAT_BOB_ID CHAT_MARK BASE_DOMAIN TEST_USER_PASSWORD CHAT_LIVEKIT_API_KEY CHAT_LIVEKIT_API_SECRET

webmail() {   # webmail [<CHAT_CALLS_URL>]: Bulwark with that call server (none given: as the
  if [ $# = 1 ]; then          # stack is set up), once it answers
    CHAT_CALLS_URL=$1 docker compose up -d --no-deps bulwark >/dev/null 2>&1
  else
    docker compose up -d --no-deps bulwark >/dev/null 2>&1
  fi
  for _ in $(seq 60); do
    [ "$(docker inspect -f '{{.State.Health.Status}}' "$(docker compose ps -q bulwark)")" = healthy ] && return 0
    sleep 2
  done
  echo "runner: the webmail didn't come back"; return 1
}
restore() { server permissions_back >/dev/null 2>&1 || echo "runner: permissions not put back"; webmail; }
trap restore EXIT

check() {   # check <extra docker options...>
  docker run --rm --network konbi_default -e BASE_DOMAIN -e TEST_USER_PASSWORD -e CHAT_ALICE_ID -e CHAT_BOB_ID -e CHAT_MARK "$@" \
    -v "$PWD/tests:/tests:ro" -v "$run:/out" mcr.microsoft.com/playwright/python:v1.55.0-noble \
    sh -c "pip -q install playwright==1.55.0 >/dev/null 2>&1; timeout 560 python -u /tests/e2e_chat_calls.py"
}
webmail "${CALLS_URL:-wss://calls.$BASE_DOMAIN:8443}"
check -e CHAT_LIVEKIT_API_KEY -e CHAT_LIVEKIT_API_SECRET &
browser=$!
# Does a step the browser asks for, once. A step that fails is said; the browser's check then fails.
step() {
  name=$1; shift
  if [ -f "$run/$name.ask" ] && [ ! -f "$run/$name.done" ]; then
    "$@" >/dev/null || echo "runner: step $name failed"
    touch "$run/$name.done"
  fi
}
while kill -0 $browser 2>/dev/null; do
  step no_camera server no_camera
  step no_join server no_join
  step permissions_back server permissions_back
  sleep 1
done
result=0; wait $browser || result=1
echo "--- with no call server"
webmail ""
check -e CHECK_CALLS=off || result=1
echo "screenshots: $run"
exit $result
