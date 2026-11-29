#!/bin/sh
# The vault's backup, tried: makes a check account with one item, backs the running vault up,
# restores into a throwaway stack (project "vaultrestore", its own volumes, nothing
# published), checks the account, the item, a stored file and the state there, and removes
# it all, the check account included.
set -eu
cd "$(dirname "$0")/.."
. ./.env
work=$(mktemp -d); chmod 700 "$work"
throwaway() { docker compose -p vaultrestore --env-file "$work/env" "$@"; }
live() { docker compose exec -T -e MARK vault-service python - "$1" < tests/check_vault_restore.py; }
file=/data/attachments/konbi-restore-check
cleanup() {
  status=$?
  [ -f "$work/env" ] && throwaway down -v >/dev/null 2>&1
  ( unset $(grep -oE '^(VAULT_|LLDAP_VAULT_)[A-Z_]*' .env); live clean; docker compose exec -T vaultwarden rm -rf "$file" ) || echo "check account or file left behind" >&2
  rm -rf "$work"
  [ $status = 0 ] || echo "vault restore ok: False"
}
trap cleanup EXIT
export MARK="$(openssl rand -hex 16)"

docker compose exec -T -e MARK vaultwarden sh -c "mkdir -p $file && printf %s \"\$MARK\" > $file/mark"
wrote=$(live write); echo "$wrote" | grep '^ok'
sh scripts/backup-vault.sh "$work/backups"
backup=$(ls -d "$work"/backups/*/)

# The throwaway stack's .env has none of the vault's settings: they come out of the backup.
# Nor the lines that open calls: the throwaway stack takes no fixed address and no port.
grep -vE '^(VAULT_|LLDAP_VAULT_|CALLS_|COMPOSE_FILE=)' .env > "$work/env"
passphrase=$(sed -n 's/^VAULT_BACKUP_PASSPHRASE=//p' .env)
unset $(grep -oE '^(VAULT_|LLDAP_VAULT_)[A-Z_]*' .env)
VAULT_BACKUP_PASSPHRASE=$passphrase COMPOSE="docker compose -p vaultrestore --env-file $work/env" ENV_FILE="$work/env" \
  sh scripts/restore-vault.sh "$backup" --replace
set -a; . "$work/env"; set +a
throwaway up -d --no-deps vaultwarden vault-service >/dev/null 2>&1
for i in $(seq 1 60); do
  [ "$(docker inspect -f '{{.State.Health.Status}}' vaultrestore-vaultwarden-1 vaultrestore-vault-service-1 2>/dev/null | grep -c '^healthy')" = 2 ] && break
  [ "$i" = 60 ] && { throwaway logs | tail -20; exit 1; }
  sleep 2
done
read_back=$(throwaway exec -T -e MARK vault-service python - read < tests/check_vault_restore.py); echo "$read_back" | grep '^ok'
[ "$(echo "$wrote" | grep '^fingerprint')" = "$(echo "$read_back" | grep '^fingerprint')" ] || { echo "accounts or state differ"; exit 1; }
echo "ok   the same accounts and the same owners"
[ "$(throwaway exec -T vaultwarden cat $file/mark)" = "$MARK" ] || { echo "the stored file differs"; exit 1; }
echo "ok   the stored file came back"
echo "vault restore ok: True"
