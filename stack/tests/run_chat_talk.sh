#!/bin/sh
# Browser checks of conversations in Chat: e2e_chat_talk.py (default; stops Chatto for a
# moment), e2e_chat_threads.py or e2e_chat_rooms.py. They post messages in "general" and in alice's and bob's
# direct message. Screenshots go to a new folder (below $OUT if set).
# Usage: sh tests/run_chat_talk.sh [e2e_chat_threads | e2e_chat_rooms]
set -eu
cd "$(dirname "$0")/.."
check=${1:-e2e_chat_talk}
. ./.env
base=${OUT:-/tmp}; mkdir -p "$base"
run=$(mktemp -d "$base/chat-talk.XXXXXX"); chmod 777 "$run"
server() { docker compose exec -T chat-service python - "$@" < tests/chat_help.py; }
ids=$(server prepare | tail -1); CHAT_ALICE_ID=${ids% *}; CHAT_BOB_ID=${ids#* }
CHAT_MARK=m$(date +%s)
export CHAT_ALICE_ID CHAT_BOB_ID CHAT_MARK BASE_DOMAIN TEST_USER_PASSWORD
trap 'docker compose start chatto >/dev/null 2>&1' EXIT
docker run --rm --network konbi_default -e BASE_DOMAIN -e TEST_USER_PASSWORD -e CHAT_ALICE_ID -e CHAT_BOB_ID -e CHAT_MARK \
  -v "$PWD/tests:/tests:ro" -v "$run:/out" mcr.microsoft.com/playwright/python:v1.55.0-noble \
  sh -c "pip -q install playwright==1.55.0 >/dev/null 2>&1; python -u /tests/$check.py" &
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
  step history server history dm 70 "$CHAT_MARK"
  step stop docker compose stop chatto
  step start docker compose start chatto
  sleep 1
done
echo "screenshots: $run"
wait $browser
