#!/bin/sh
# Calls by their public name and address (check_calls_public.py), from a container in the
# host's network. Needs compose.calls.yaml on (.env) and LIVEKIT_CLIENT_DIR: a folder holding
# livekit-client.umd.js (npm package livekit-client, dist/, the webmail's version). Joins a
# room of its own on the call server; changes nothing. Usage: sh tests/run_calls_public.sh
set -eu
cd "$(dirname "$0")/.."
. ./.env
: "${CALLS_PUBLIC_IP:?calls are not public: no CALLS_PUBLIC_IP in .env}"
dir=${LIVEKIT_CLIENT_DIR:?set LIVEKIT_CLIENT_DIR to the dist folder of livekit-client}
# Addresses TURN must not reach: other containers of the stack, its gateways, this host's own.
addresses() { docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{.Gateway}} {{end}}' "$(docker compose ps -q "$1")"; }
CALLS_ADDRESS="${CALLS_NET:-172.30.77}.2"
PRIVATE_PEERS="127.0.0.1 ${CALLS_NET:-172.30.77}.1 $({ addresses lldap; addresses chatto; addresses chat-nats; } | tr ' ' '\n' | sort -u | tr '\n' ' ')"
export BASE_DOMAIN CALLS_PUBLIC_IP CHAT_LIVEKIT_API_KEY CHAT_LIVEKIT_API_SECRET CALLS_ADDRESS PRIVATE_PEERS
docker run --rm --network host -e BASE_DOMAIN -e CALLS_PUBLIC_IP -e CHAT_LIVEKIT_API_KEY -e CHAT_LIVEKIT_API_SECRET -e CALLS_ADDRESS -e PRIVATE_PEERS \
  -v "$PWD/tests:/tests:ro" -v "$dir:/livekit:ro" mcr.microsoft.com/playwright/python:v1.55.0-noble \
  sh -c "pip -q install playwright==1.55.0 >/dev/null 2>&1; timeout 280 python -u /tests/check_calls_public.py"
