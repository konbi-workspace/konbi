#!/bin/sh
# Moving Vaultwarden to another release (bulwark-vault SPEC 14). Read the release notes
# first; security fixes are taken at once.
#   sh scripts/upgrade-vaultwarden.sh <tag>            checks only, the running vault stays as it is
#   sh scripts/upgrade-vaultwarden.sh <tag> --apply    the checks, then change the pinned tag and restart
# The checks: a backup; Bitwarden's command-line client against the new release; the backup
# restored into a throwaway stack that runs the new release. Needs ../../bulwark-vault and
# alice and bob's test directory, as the other vault checks do.
set -eu
cd "$(dirname "$0")/.."
tag=${1:-}; apply=${2:-}
case $tag in ''|*[!0-9A-Za-z._-]*) echo "usage: sh scripts/upgrade-vaultwarden.sh <tag> [--apply]" >&2; exit 1;; esac
[ -z "$apply" ] || [ "$apply" = --apply ] || { echo "unknown option $apply" >&2; exit 1; }
interop=../../bulwark-vault/scripts/interop/run.sh
[ -f "$interop" ] || { echo "no $interop: clone bulwark-vault beside infra" >&2; exit 1; }
now=$(sed -n 's/.*image: vaultwarden\/server:${VAULTWARDEN_TRY:-\([^}]*\)}.*/\1/p' compose.yaml)
[ -n "$now" ] || { echo "no pinned tag found in compose.yaml" >&2; exit 1; }
echo "== Vaultwarden $now -> $tag"
docker pull -q "vaultwarden/server:$tag"

echo "== 1. backup of the running vault (kept: restoring it is the way back)"
sh scripts/backup-vault.sh
echo "== 2. Bitwarden's client against $tag"
VAULTWARDEN="vaultwarden/server:$tag" timeout 600 sh "$interop"
echo "== 3. a backup restored into a throwaway stack running $tag"
VAULTWARDEN_TRY="$tag" sh tests/run_vault_restore.sh

if [ -z "$apply" ]; then echo "checks passed for $tag; nothing was changed (add --apply)"; exit 0; fi
echo "== 4. changing the pinned tag and restarting"
sed -i "s|\(image: vaultwarden/server:\${VAULTWARDEN_TRY:-\)[^}]*}|\1$tag}|" compose.yaml
sed -i "s|^\(VAULTWARDEN=\"\${VAULTWARDEN:-vaultwarden/server:\)[^}]*}|\1$tag}|" "$interop"
set -a; . ./.env; set +a
docker compose up -d --no-deps vaultwarden
for i in $(seq 1 60); do
  [ "$(docker inspect -f '{{.State.Health.Status}}' "$(docker compose ps -q vaultwarden)")" = healthy ] && break
  [ "$i" = 60 ] && { docker compose logs --tail 20 vaultwarden; exit 1; }
  sleep 2
done
docker compose exec -T -e LLDAP_ADMIN_PASSWORD vault-service python3 - < tests/check_vault_service.py | tail -1
echo "now running $tag; commit compose.yaml and bulwark-vault's scripts/interop/run.sh"
