#!/bin/sh
# Install the stack, or bring it back to what this folder says. Safe to re-run.
set -eu
cd "$(dirname "$0")/.."
# retry <command>: until it works, for five minutes (a first start: images, certificates).
retry() {
  for i in $(seq 1 60); do "$@" && return 0; sleep 5; done
  echo "gave up: $*" >&2; return 1
}
sh scripts/gen-secrets.sh
sh scripts/gen-chat-secrets.sh
. ./.env
case " $BASE_DOMAIN $MAIL_DOMAIN ${ADMIN_USER:-changeme} " in
  *" example.com "*|*" changeme "*) echo "set BASE_DOMAIN, MAIL_DOMAIN and ADMIN_USER in .env (scripts/configure.py), then run this again" >&2; exit 1;;
esac
# An .env without these was made before they existed: konbi.
[ "${BRAND_NAME:-konbi}" != changeme ] && [ "${TEAM_NAME:-konbi}" != changeme ] \
  || { echo "set BRAND_NAME and TEAM_NAME in .env (scripts/configure.py), then run this again" >&2; exit 1; }
case ${DIRECTORY:-open} in open|private) ;; *) echo "DIRECTORY in .env: open or private" >&2; exit 1;; esac
ICONS=${ICONS_DIR:-./icons}
[ "$ICONS" != ./brand/icons ] || sh scripts/brand-icons.sh
sh scripts/gen-authelia-secrets.sh
docker compose up -d lldap
echo "waiting for LLDAP..."
retry curl -fsS -o /dev/null http://127.0.0.1:17170/health
python3 -I scripts/seed-lldap.py
sh scripts/setup-stalwart.sh
docker compose up -d
# The apps reach each other by their public names, over HTTPS: without certificates, SFTPGo restarts
# over and over and the steps below fail with long errors. Wait for them, or say what to do.
echo "waiting for the certificates..."
certificate() { for i in $(seq 1 36); do curl -sS -o /dev/null "https://$1/" 2>/dev/null && return 0; sleep 5; done; return 1; }
for name in "auth.$BASE_DOMAIN" "mail.$BASE_DOMAIN"; do
  certificate "$name" || {
    curl -sS -o /dev/null "https://$name/" || true   # the reason, in curl's words
    cat >&2 <<END

No certificate for https://$name after three minutes, so konbi is not ready yet. Check that:
  - $name points at this server (A record; a new record can take a while to be seen);
  - ports 80 and 443 reach this server from the internet;
  - what Caddy says: docker compose logs caddy
Then run the same command again. Nothing is lost.
END
    exit 1
  }
done
retry python3 -I scripts/setup-immich.py
docker compose up -d           # sftpgo-hooks takes a new Immich key
# send.sh replaces icons/ with a new folder; a running Caddy keeps seeing the deleted one (empty,
# so every icon is a 404 and no browser offers to install). Same folder? Then nothing to do.
# The same for signin/, and for the Caddyfile itself.
if [ "$(stat -c %i "$ICONS" signin caddy/Caddyfile)" != "$(docker compose exec -T caddy stat -c %i /etc/caddy/icons /etc/caddy/signin /etc/caddy/Caddyfile 2>/dev/null || true)" ]; then
  docker compose up -d --force-recreate caddy
fi
# Likewise Authelia and its configuration (a restart signs people out of the sign-in page, not the webmail).
# By content: send.sh replaces the file every time, changed or not.
if ! docker compose exec -T authelia cat /config/configuration.yml 2>/dev/null | cmp -s - authelia/configuration.yml; then
  docker compose up -d --force-recreate authelia
fi
# WG Portal's rules and configuration: read when it starts.
if [ "$(cat vpn/firewall.sh vpn/config.yaml | sha256sum)" != "$(docker compose exec -T wg-portal cat /firewall.sh /app/config/config.yaml 2>/dev/null | sha256sum)" ]; then
  docker compose up -d --force-recreate wg-portal adguard   # AdGuard lives on wg-portal's network
fi
# Never ban the stack's own network (the webmail reaches SFTPGo from it).
retry sh -c 'docker compose exec -T sftpgo-hooks python3 - < scripts/setup-defender.py'
# The address books, now (the Admin service then keeps them; README, "Directory").
retry python3 -I scripts/sync-directory.py
retry curl -fsS -o /dev/null "https://mail.$BASE_DOMAIN/api/health"
# konbi's look on the sign-in page hangs on the name of Authelia's script (caddy/Caddyfile).
entry=$(grep -o 'path /static/js/index\.[A-Za-z0-9_-]*\.js' caddy/Caddyfile | grep -o 'index\..*')
docker compose exec -T caddy wget -qO- http://authelia:9091/ 2>/dev/null | grep -qF "$entry" \
  || echo "warning: the sign-in page's script is no longer $entry (caddy/Caddyfile): it shows plain Authelia" >&2
python3 -I scripts/install-plugins.py
sh scripts/order-plugins.sh
echo "stack up: https://mail.$BASE_DOMAIN"
