#!/bin/sh
# Apply stalwart/plan-*.ndjson.tmpl to Stalwart declaratively:
# stop it, start it in recovery mode, apply the plans with stalwart-cli, start it normally.
# Safe to re-run (plans use upsert/update).
set -eu
cd "$(dirname "$0")/.."
. ./.env
CLI_IMAGE=stalwartlabs/cli:1.0.14
NET=konbi_default
TMP=$(mktemp -d); trap 'rm -rf "$TMP"; docker rm -f stalwart-recovery >/dev/null 2>&1 || true' EXIT

recovery() {
  docker compose stop stalwart >/dev/null 2>&1 || true
  docker rm -f stalwart-recovery >/dev/null 2>&1 || true
  docker compose run -d --name stalwart-recovery --no-deps \
    -e STALWART_RECOVERY_MODE=1 -e STALWART_RECOVERY_ADMIN="admin:$STALWART_RECOVERY_PASSWORD" stalwart >/dev/null
  for i in $(seq 1 30); do
    docker run --rm --network $NET curlimages/curl:8.10.1 -fs http://stalwart-recovery:8080/healthz/live >/dev/null 2>&1 && break
    sleep 1
  done
}
normal() {
  docker rm -f stalwart-recovery >/dev/null
  docker compose up -d stalwart >/dev/null
}
cli() {
  docker run --rm --network $NET -e STALWART_URL=http://stalwart-recovery:8080 -e STALWART_USER=admin \
    -e STALWART_PASSWORD="$STALWART_RECOVERY_PASSWORD" $CLI_IMAGE --no-color "$@"
}
# grant_impersonate <name before @>: the account may act for each user. Fails when Stalwart
# doesn't know the account yet (an LDAP account is known after its first sign-in).
grant_impersonate() {
  id=$(cli query Account --json 2>/dev/null | python3 -I -c "import json,sys
for l in sys.stdin:
    try: a=json.loads(l)
    except ValueError: continue
    if str(a.get('emailAddress','')).startswith(sys.argv[1]+'@'): print(a['id']); break" "$1")
  [ -n "$id" ] || return 1
  cli update Account "$id" --json '{"permissions":{"@type":"Merge","enabledPermissions":{"impersonate":true},"disabledPermissions":{}}}' | tail -1
}

# A first start in normal mode makes Stalwart's default roles (what an account may do). A new
# server whose first start is in recovery mode gets none, and no account can open its mailbox.
docker compose up -d --wait stalwart >/dev/null

recovery

apply() {   # apply <template>
  name=$(basename "$1" .tmpl)
  python3 -I scripts/render.py "$1" > "$TMP/$name"
  echo "== $name"
  docker run --rm --network $NET -v "$TMP/$name:/plan.ndjson:ro" \
    -e STALWART_URL=http://stalwart-recovery:8080 -e STALWART_USER=admin -e STALWART_PASSWORD="$STALWART_RECOVERY_PASSWORD" \
    $CLI_IMAGE --no-color apply --file /plan.ndjson | tail -n +2
}
for tmpl in stalwart/plan-*.ndjson.tmpl; do apply "$tmpl"; done
# With a Cloudflare token, the mail server keeps its own DNS records there (README, "DNS records").
if [ -n "${CLOUDFLARE_API_TOKEN:-}" ]; then apply stalwart/dns-cloudflare.ndjson.tmpl; fi

# The webmail's sign-in account (README, "Signing in"). Nobody can sign in to the webmail without
# it, so on a first run it signs in once here and gets the permission straight away.
if ! grant_impersonate webmail; then
  normal
  ok=
  for i in $(seq 1 30); do
    printf 'user = "webmail@%s:%s"\n' "$MAIL_DOMAIN" "$WEBMAIL_SIGN_IN_PASSWORD" |
      docker run --rm -i --network $NET curlimages/curl:8.10.1 -fsL -o /dev/null -K - http://stalwart:8080/.well-known/jmap && { ok=1; break; }
    sleep 1
  done
  [ -n "$ok" ] || { echo "webmail@$MAIL_DOMAIN can't sign in: run scripts/seed-lldap.py first" >&2; exit 1; }
  recovery
  grant_impersonate webmail
fi

normal
echo "stalwart: config applied and restarted"
