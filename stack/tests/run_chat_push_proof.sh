#!/bin/sh
# Browser check of Chat proof 6, push (e2e_chat_push_proof.py).
set -eu
cd "$(dirname "$0")/.."
. ./.env
chat_password() {   # kept by chat_connect.py; passed on in the environment, never shown
  docker compose -f compose.yaml -f compose.chat.yaml exec -T sftpgo-hooks python -c \
    "import sys; sys.path.insert(0, '/app'); import chat_connect as c; print(c.load()['people']['$1']['password'])"
}
CHAT_ALICE_PASSWORD=$(chat_password alice); CHAT_BOB_PASSWORD=$(chat_password bob)
export CHAT_ALICE_PASSWORD CHAT_BOB_PASSWORD BASE_DOMAIN CHAT_VAPID_PUBLIC_KEY
docker run --rm --network konbi_default -e BASE_DOMAIN -e CHAT_VAPID_PUBLIC_KEY -e CHAT_ALICE_PASSWORD -e CHAT_BOB_PASSWORD \
  -v "$PWD/tests:/tests:ro" mcr.microsoft.com/playwright/python:v1.55.0-noble \
  sh -c "pip -q install playwright==1.55.0 >/dev/null 2>&1; python -u /tests/e2e_chat_push_proof.py"
