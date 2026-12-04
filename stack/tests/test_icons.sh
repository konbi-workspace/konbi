#!/bin/sh
# Every icon path in the Caddyfile serves konbi's file, asked to a Caddy of its own beside the
# running stack (which is left as it is), and each app's start page names no icon that is missed.
set -eu
cd "$(dirname "$0")/.."
. ./.env
ICONS=$(cd "${ICONS_DIR:-./icons}" && pwd)
NAME=konbi-icons-test
TMP=$(mktemp -d); trap 'docker rm -f $NAME >/dev/null 2>&1 || true; rm -rf "$TMP"' EXIT
chmod 755 "$TMP"; mkdir "$TMP/extra"
{ printf '{\n\tlocal_certs\n}\n'; cat caddy/Caddyfile; } > "$TMP/Caddyfile"
docker run -d --name $NAME --network konbi_default -e BASE_DOMAIN=icons.test \
  -v "$TMP/Caddyfile:/etc/caddy/Caddyfile:ro" -v "$TMP/extra:/etc/caddy/extra:ro" -v "$ICONS:/etc/caddy/icons:ro" \
  caddy:2.11.9 >/dev/null
docker run --rm -i --network konbi_default -e PROXY=$NAME -v "$ICONS:/icons:ro" -v "$PWD/caddy/Caddyfile:/Caddyfile:ro" \
  --entrypoint python3 konbi-sftpgo-hooks - < tests/icons_check.py
