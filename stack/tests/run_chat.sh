#!/bin/sh
# Browser check of the Chat app (e2e_chat.py). Posts two messages as bob in "general" and
# stops chat-relay for a moment. Screenshots go to a new folder (below $OUT if set).
set -eu
cd "$(dirname "$0")/.."
. ./.env
base=${OUT:-/tmp}; mkdir -p "$base"
run=$(mktemp -d "$base/chat-app.XXXXXX"); chmod 777 "$run"
server() { docker compose exec -T chat-service python - "$@" < tests/chat_help.py; }
ids=$(server prepare | tail -1); CHAT_BOB_ID=${ids#* }
export CHAT_BOB_ID BASE_DOMAIN TEST_USER_PASSWORD
trap 'docker compose start chat-relay >/dev/null 2>&1' EXIT
docker run --rm --network konbi_default -e BASE_DOMAIN -e TEST_USER_PASSWORD -e CHAT_BOB_ID \
  -v "$PWD/tests:/tests:ro" -v "$run:/out" mcr.microsoft.com/playwright/python:v1.55.0-noble \
  sh -c "pip -q install playwright==1.55.0 >/dev/null 2>&1; python -u /tests/e2e_chat.py" &
browser=$!
# Does a step the browser asks for, once. A step that fails is said; the browser's check then fails.
step() {
  name=$1; shift
  if [ -f "$run/$name.ask" ] && [ ! -f "$run/$name.done" ]; then
    "$@" >/dev/null || echo "runner: step $name failed"
    touch "$run/$name.done"
  fi
}
gap() { server post general gap && docker compose start chat-relay; }
while kill -0 $browser 2>/dev/null; do
  step post-general server post general live
  step read-general server read general
  step cut docker compose stop chat-relay
  step post-gap gap
  sleep 1
done
echo "screenshots: $run"
wait $browser
