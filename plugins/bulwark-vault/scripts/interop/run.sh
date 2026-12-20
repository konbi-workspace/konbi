#!/bin/sh
# Interoperability check (SPEC 15, proof P1, and after every Vaultwarden upgrade): the
# plugin's encryption and Bitwarden's command-line client read and change the same account.
# Throwaway containers on their own network; nothing of the stack is touched. Downloads the
# Vaultwarden image and @bitwarden/cli (a test tool only, not part of the plugin).
#   sh scripts/interop/run.sh
set -eu
cd "$(dirname "$0")/../.."
VAULTWARDEN="${VAULTWARDEN:-vaultwarden/server:1.37.5}"
BW_VERSION="${BW_VERSION:-latest}"
tls=$(mktemp -d)
net=vault-interop-$$
cleanup() { docker rm -f "$net-vw" >/dev/null 2>&1 || true; docker network rm "$net" >/dev/null 2>&1 || true; rm -rf "$tls"; }
trap cleanup EXIT INT TERM

openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=vw -addext subjectAltName=DNS:vw \
  -keyout "$tls/key.pem" -out "$tls/cert.pem" 2>/dev/null
chmod 755 "$tls"; chmod 644 "$tls"/*.pem
export ADMIN_TOKEN="$(openssl rand -base64 36)"
export VAULT_PASSWORD="$(openssl rand -base64 24)"

docker network create "$net" >/dev/null
docker run -d --name "$net-vw" --network "$net" --network-alias vw -v "$tls:/tls:ro" \
  -e ADMIN_TOKEN -e DOMAIN=https://vw -e ROCKET_PORT=443 -e 'ROCKET_TLS={certs="/tls/cert.pem",key="/tls/key.pem"}' \
  -e SIGNUPS_ALLOWED=false -e INVITATIONS_ALLOWED=false -e WEB_VAULT_ENABLED=false -e ENABLE_WEBSOCKET=false \
  -e ORG_CREATION_USERS=proof@konbi.test -e SENDS_ALLOWED=false -e DISABLE_ICON_DOWNLOAD=true -e PASSWORD_HINTS_ALLOWED=false \
  -e LOGIN_RATELIMIT_SECONDS=1 -e LOGIN_RATELIMIT_MAX_BURST=100 -e I_REALLY_WANT_VOLATILE_STORAGE=true "$VAULTWARDEN" >/dev/null
sleep 3
[ "$(docker inspect -f '{{.State.Running}}' "$net-vw")" = true ] || { docker logs "$net-vw" 2>&1 | tail -15; exit 1; }

docker run --rm --network "$net" -v "$PWD:/w:ro" -v "$tls:/tls:ro" -e ADMIN_TOKEN -e VAULT_PASSWORD -e BW_VERSION="$BW_VERSION" \
  -v konbi-vault-interop-npm:/tmp/.npm -e NODE_EXTRA_CA_CERTS=/tls/cert.pem -e HOME=/tmp node:24-bookworm-slim sh -c '
    mkdir /tmp/bw && cd /tmp/bw && npm install --no-audit --no-fund --silent "@bitwarden/cli@$BW_VERSION" >/dev/null &&
    PATH="/tmp/bw/node_modules/.bin:$PATH" node /w/scripts/interop/interop.mjs'
echo "== Vaultwarden's warnings and errors"
docker logs "$net-vw" 2>&1 | grep -E "\[(WARN|ERROR)\]" | cut -c1-200 | sort | uniq -c | head -20 || true
