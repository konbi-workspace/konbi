#!/bin/sh
# Apply stalwart/plan-*.ndjson.tmpl to Stalwart declaratively:
# stop it, start it in recovery mode, apply the plans with stalwart-cli, start it normally.
# Safe to re-run (plans use upsert/update).
set -eu
cd "$(dirname "$0")/.."
. ./.env
# .env DIRECTORY: only "open" (or none) lets every account list the others (README, "Directory").
if [ "${DIRECTORY:-open}" = open ]; then DIRECTORY_QUERIES=true; else DIRECTORY_QUERIES=false; fi
export DIRECTORY_QUERIES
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
# grant <name before @> <permission>...: give the account those. Fails when Stalwart doesn't
# know the account yet (an LDAP account is known after its first sign-in).
grant() {
  id=$(cli query Account --json 2>/dev/null | python3 -I -c "import json,sys
for l in sys.stdin:
    try: a=json.loads(l)
    except ValueError: continue
    if str(a.get('emailAddress','')).startswith(sys.argv[1]+'@'): print(a['id']); break" "$1")
  [ -n "$id" ] || return 1
  shift
  list=$(printf '"%s":true,' "$@")
  cli update Account "$id" --json "{\"permissions\":{\"@type\":\"Merge\",\"enabledPermissions\":{${list%,}},\"disabledPermissions\":{}}}" | tail -1
}
# ensure <name before @> <password> <permission>...: grant, signing the account in first if
# Stalwart doesn't know it yet. Run in recovery mode, and left there.
ensure() {
  who=$1; password=$2; shift 2
  grant "$who" "$@" && return
  normal
  ok=
  for i in $(seq 1 30); do
    printf 'user = "%s@%s:%s"\n' "$who" "$MAIL_DOMAIN" "$password" |
      docker run --rm -i --network $NET curlimages/curl:8.10.1 -fsL -o /dev/null -K - http://stalwart:8080/.well-known/jmap && { ok=1; break; }
    sleep 1
  done
  [ -n "$ok" ] || { echo "$who@$MAIL_DOMAIN can't sign in: run scripts/seed-lldap.py first" >&2; exit 1; }
  recovery
  grant "$who" "$@"
}

# A first start in normal mode makes Stalwart's default roles (what an account may do). A new
# server whose first start is in recovery mode gets none, and no account can open its mailbox.
docker compose up -d --wait stalwart >/dev/null

recovery

apply() {   # apply <template>
  name=$(basename "$1" .tmpl)
  ${RENDER:-python3 -I scripts/render.py} "$1" > "$TMP/$name"
  echo "== $name"
  docker run --rm --network $NET -v "$TMP/$name:/plan.ndjson:ro" \
    -e STALWART_URL=http://stalwart-recovery:8080 -e STALWART_USER=admin -e STALWART_PASSWORD="$STALWART_RECOVERY_PASSWORD" \
    $CLI_IMAGE --no-color apply --file /plan.ndjson | tail -n +2
}
for tmpl in stalwart/plan-*.ndjson.tmpl; do apply "$tmpl"; done
# With a DNS provider Stalwart has an object for, the mail server keeps its own DNS records there (README, "DNS records").
if python3 -I scripts/dns-server.py --check; then RENDER="python3 -I scripts/dns-server.py" apply stalwart/dns-provider.ndjson.tmpl; fi

# The webmail's sign-in account (README, "Signing in"). Nobody can sign in to the webmail without
# it, so on a first run it signs in once here and gets the permission straight away.
ensure webmail "$WEBMAIL_SIGN_IN_PASSWORD" impersonate
# The account that keeps the address books also makes leaving a group take effect
# (sftpgo-hooks/directory.py): it may make the server forget what it remembers of the directory,
# and empty the groups it still holds for someone who has none (reading and changing accounts).
ensure directory-sync "$DIRECTORY_SYNC_PASSWORD" sysActionCreate actionInvalidateCaches sysAccountQuery sysAccountGet sysAccountUpdate
# Backups (backup-service) reads each person's mail, contacts and calendars for their own backup.
ensure backup-reader "$BACKUP_MAIL_PASSWORD" impersonate
# Mail import (import-service) writes the mail it copies into the mailbox of the person who asked for it.
ensure import-writer "$IMPORT_MAIL_PASSWORD" impersonate
# Appointments (booking-service): each person's busy times, and their appointments in their calendar.
ensure booking "$BOOKING_MAIL_PASSWORD" impersonate

# Home > Administration > Mail server (admin-service, admin_mail.py): only the settings it shows.
# Nothing of the Enterprise edition (tenants, AI, alerts, metrics, archiving) is granted.
ensure mail-admin "$MAIL_ADMIN_PASSWORD" sysSystemSettingsGet sysDomainGet sysDomainQuery sysCertificateGet sysCertificateQuery \
  sysQueuedMessageGet sysQueuedMessageQuery sysQueuedMessageUpdate sysQueuedMessageDestroy \
  sysSpamSettingsGet sysSpamSettingsUpdate sysSpamClassifierGet sysSpamClassifierUpdate sysTaskCreate sysTaskGet sysTaskQuery \
  sysSecurityGet sysSecurityUpdate sysBlockedIpGet sysBlockedIpQuery sysBlockedIpCreate sysBlockedIpDestroy \
  sysAllowedIpGet sysAllowedIpQuery sysAllowedIpCreate sysAllowedIpDestroy sysActionCreate actionReloadBlockedIps \
  sysDmarcExternalReportGet sysDmarcExternalReportQuery sysTlsExternalReportGet sysTlsExternalReportQuery
normal
echo "stalwart: config applied and restarted"
