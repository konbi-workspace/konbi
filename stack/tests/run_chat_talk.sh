#!/bin/sh
# Browser checks of conversations in Chat: e2e_chat_talk.py (default; stops Chatto for a
# moment), e2e_chat_threads.py, e2e_chat_rooms.py, e2e_chat_format.py, e2e_chat_daily.py
# (notifications, status, My threads; deletes alice's notifications first),
# e2e_chat_people.py (members, profiles, pins, a room notice, invitations; uses the room
# "people-check"), e2e_chat_find.py (search, the quick switcher, next unread),
# e2e_chat_settings.py (personal settings; changes alice's and puts them back),
# e2e_chat_admin.py (rooms and groups; bob is an admin for it; leaves the room
# "admin-check" archived), e2e_chat_roles.py (roles, members, permissions and
# suspensions, likewise; deactivates alice for a moment), e2e_chat_server.py (bots, invite
# codes, server settings, system, events and jobs; bob is an owner for it) or
# e2e_chat_files.py (also fetches Chrome for the video). They post messages in "general" and
# in alice's and bob's direct message. Screenshots go to a new folder (below $OUT if set).
# Usage: sh tests/run_chat_talk.sh [e2e_chat_threads | e2e_chat_rooms | e2e_chat_files | e2e_chat_format | e2e_chat_interop | e2e_chat_daily | e2e_chat_people | e2e_chat_find | e2e_chat_settings | e2e_chat_admin | e2e_chat_roles | e2e_chat_server]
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
finish() {
  docker compose start chatto >/dev/null 2>&1
  case "$check" in
    e2e_chat_admin) server admin_off >/dev/null || echo "runner: the admin check isn't tidied up";;
    e2e_chat_roles) server roles_off >/dev/null || echo "runner: the roles check isn't tidied up";;
    e2e_chat_server) server server_off >/dev/null || echo "runner: the server check isn't tidied up";;
  esac
}
trap finish EXIT
setup="pip -q install playwright==1.55.0 >/dev/null 2>&1"
if [ "$check" = e2e_chat_files ]; then
  setup="$setup; playwright install chrome >/dev/null 2>&1"
  # Eight seconds of test picture and tone, made by the Chat server's own ffmpeg.
  docker compose exec -T chatto ffmpeg -v error -f lavfi -i testsrc=duration=8:size=640x360:rate=15 -f lavfi -i sine=duration=8 \
    -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest -movflags frag_keyframe+empty_moov -f mp4 pipe:1 > "$run/clip.mp4"
fi
docker run --rm --network konbi_default -e BASE_DOMAIN -e TEST_USER_PASSWORD -e CHAT_ALICE_ID -e CHAT_BOB_ID -e CHAT_MARK \
  -v "$PWD/tests:/tests:ro" -v "$run:/out" mcr.microsoft.com/playwright/python:v1.55.0-noble \
  sh -c "$setup; python -u /tests/$check.py" &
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
  step slow server slow
  step slow_off server slow_off
  step people server people
  step people_off server people_off
  step admin_on server admin_on
  step roles_on server roles_on
  step server_on server server_on
  sleep 1
done
echo "screenshots: $run"
wait $browser
