#!/bin/sh
# Browser check of Chat proof 4 (e2e_chat_signin_proof.py). It deactivates bob's Chat account
# for its last step and enables it again; meanwhile the account service is paused, or its sync
# would enable bob (still in the group) before he signs in. Screenshots go to $OUT.
set -eu
cd "$(dirname "$0")/.."
. ./.env
OUT=${OUT:-/tmp/chat-signin-proof}; mkdir -p "$OUT"; chmod 777 "$OUT"
rm -f "$OUT/ready-to-deactivate" "$OUT/deactivated"
service() { docker compose exec -T chat-service python -c \
  "import sys; sys.path.insert(0, '/app'); import accounts as a; $1"; }
account_id() { service "print(a.record('$1')['id'])"; }
set_bob() { service "a.set_active('bob', a.record('bob'), $1)"; }
CHAT_ALICE_ID=$(account_id alice); CHAT_BOB_ID=$(account_id bob)
export CHAT_ALICE_ID CHAT_BOB_ID BASE_DOMAIN TEST_USER_PASSWORD MAIL_SORTER_PASSWORD
restore() {                                                 # whatever happens, bob comes back
  docker compose unpause chat-service >/dev/null 2>&1 || true
  set_bob True
}
trap restore EXIT
docker run --rm --network konbi_default -e BASE_DOMAIN -e TEST_USER_PASSWORD -e MAIL_SORTER_PASSWORD \
  -e CHAT_ALICE_ID -e CHAT_BOB_ID -v "$PWD/tests:/tests:ro" -v "$OUT:/out" mcr.microsoft.com/playwright/python:v1.55.0-noble \
  sh -c "pip -q install playwright==1.55.0 >/dev/null 2>&1; python -u /tests/e2e_chat_signin_proof.py" &
browser=$!
while kill -0 $browser 2>/dev/null; do
  if [ -f "$OUT/ready-to-deactivate" ]; then
    set_bob False; docker compose pause chat-service >/dev/null 2>&1
    touch "$OUT/deactivated"; break
  fi
  sleep 1
done
wait $browser
