#!/bin/sh
# Puts a vault backup (scripts/backup-vault.sh) back. It REPLACES every vault, vault-service's
# state, and the vault's lines in .env (the file is copied to .env.before-restore first).
# Usage:
#   VAULT_BACKUP_PASSPHRASE=... sh scripts/restore-vault.sh <backup directory> --replace
# COMPOSE and ENV_FILE choose another stack (tests/run_vault_restore.sh restores into a
# throwaway one). Afterwards: sh scripts/up.sh
set -eu
here=$(pwd); cd "$(dirname "$0")/.."
[ $# = 2 ] && [ "$2" = --replace ] || { echo "usage: sh scripts/restore-vault.sh <backup directory> --replace" >&2; exit 2; }
from=$1; case $from in /*) ;; *) from=$here/$from ;; esac
COMPOSE=${COMPOSE:-docker compose}
ENV_FILE=${ENV_FILE:-.env}
[ -n "${VAULT_BACKUP_PASSPHRASE:-}" ] || { printf 'passphrase of the backup: '; stty -echo; read -r VAULT_BACKUP_PASSPHRASE; stty echo; echo; }
export VAULT_BACKUP_PASSPHRASE
for f in data.tar.gpg settings.tar.gpg; do [ -s "$from/$f" ] || { echo "$from/$f is missing" >&2; exit 1; }; done
umask 077
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT

decrypt() {
  $COMPOSE run --rm --no-deps -T -e VAULT_BACKUP_PASSPHRASE vault-service sh -c '
    set -eu; umask 077; d=$(mktemp -d); mkdir "$d/gpg"; printf %s "$VAULT_BACKUP_PASSPHRASE" > "$d/pass"
    gpg --homedir "$d/gpg" --batch --quiet --pinentry-mode loopback --passphrase-file "$d/pass" --decrypt'
}

# Open and check both before anything is touched.
decrypt < "$from/settings.tar.gpg" > "$work/settings.tar"
tar -C "$work" -xf "$work/settings.tar" vault.env vault.json
decrypt < "$from/data.tar.gpg" > "$work/data.tar"
list=$(tar -tf "$work/data.tar")
for f in db.sqlite3 rsa_key.pem; do printf '%s\n' "$list" | grep -qx "$f" || { echo "the backup lacks $f" >&2; exit 1; }; done

$COMPOSE stop vault-service vaultwarden >/dev/null 2>&1 || true

# 1. Settings first: the services must start with the secrets the data was made with.
cp "$ENV_FILE" "$ENV_FILE.before-restore"
{ grep -vE '^(VAULT_|LLDAP_VAULT_)' "$ENV_FILE.before-restore" || true
  grep '^VAULT_BACKUP_PASSPHRASE=' "$ENV_FILE.before-restore" || echo "VAULT_BACKUP_PASSPHRASE=$VAULT_BACKUP_PASSPHRASE"
  cat "$work/vault.env"; } > "$ENV_FILE"
chmod 600 "$ENV_FILE" "$ENV_FILE.before-restore"
# Compose prefers the shell's variables to the file's.
set -a; . "$work/vault.env"; set +a
echo "settings restored"

# 2. vault-service's state.
$COMPOSE run --rm --no-deps -T vault-service sh -c 'umask 077; cat > /state/vault.json' < "$work/vault.json"
echo "account state restored"

# 3. Vaultwarden's data, with Vaultwarden stopped. The old database's journal goes too.
$COMPOSE run --rm --no-deps -T --entrypoint sh vaultwarden -c 'find /data -mindepth 1 -delete && tar -C /data -xf -' < "$work/data.tar"
echo "vault restored from $from"
