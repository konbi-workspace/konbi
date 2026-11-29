#!/bin/sh
# The vault's backup, while it runs. Usage: sh scripts/backup-vault.sh [directory]  (backups/vault)
# Makes <directory>/<time>/ with two encrypted files:
#   data.tar.gpg       Vaultwarden's database (its own consistent copy), signing key and files
#   settings.tar.gpg   the vault's lines of .env and vault-service's state
# Both need VAULT_BACKUP_PASSPHRASE (.env). Keep the backups AND a copy of that passphrase
# off this server: without it they can't be opened, and the server's copy is lost with it.
# What a person saved stays encrypted with their master password inside the database.
set -eu
here=$(pwd); cd "$(dirname "$0")/.."
. ./.env
[ -n "${VAULT_BACKUP_PASSPHRASE:-}" ] || { echo "no VAULT_BACKUP_PASSPHRASE in .env: run scripts/gen-secrets.sh" >&2; exit 1; }
export VAULT_BACKUP_PASSPHRASE
umask 077
base=${1:-$PWD/backups/vault}; case $base in /*) ;; *) base=$here/$base ;; esac
out=$base/$(date -u +%Y%m%dT%H%M%SZ)
mkdir -p "$out"
trap 'status=$?; [ $status = 0 ] || rm -rf "$out"; exit $status' EXIT

# Standard input to an encrypted standard output, in a throwaway container: only the
# encrypted files reach the backup directory.
encrypt() {
  docker compose run --rm --no-deps -T -e VAULT_BACKUP_PASSPHRASE vault-service sh -c '
    set -eu; umask 077; d=$(mktemp -d); mkdir "$d/gpg"; printf %s "$VAULT_BACKUP_PASSPHRASE" > "$d/pass"
    gpg --homedir "$d/gpg" --batch --quiet --pinentry-mode loopback --passphrase-file "$d/pass" \
      --symmetric --cipher-algo AES256 --output -'
}
decrypt() {
  docker compose run --rm --no-deps -T -e VAULT_BACKUP_PASSPHRASE vault-service sh -c '
    set -eu; umask 077; d=$(mktemp -d); mkdir "$d/gpg"; printf %s "$VAULT_BACKUP_PASSPHRASE" > "$d/pass"
    gpg --homedir "$d/gpg" --batch --quiet --pinentry-mode loopback --passphrase-file "$d/pass" --decrypt'
}

docker compose exec -T vaultwarden sh -c '
  set -eu
  said=$(/vaultwarden backup)
  copy=$(printf "%s\n" "$said" | sed -n "s/^Backup to .\(.*\). was successful$/\1/p")
  [ -n "$copy" ] || { printf "%s\n" "$said" >&2; exit 1; }
  d=$(mktemp -d); trap "rm -rf $d $copy" EXIT
  mv "$copy" "$d/db.sqlite3"
  cd /data; files=""
  for f in rsa_key.pem attachments sends config.json; do [ -e "$f" ] && files="$files $f"; done
  tar -cf - -C "$d" db.sqlite3 -C /data $files' | encrypt > "$out/data.tar.gpg"

{ grep -E '^(VAULT_|LLDAP_VAULT_)' .env | grep -v '^VAULT_BACKUP_PASSPHRASE='; } |
  docker compose run --rm --no-deps -T -e VAULT_BACKUP_PASSPHRASE vault-service sh -c '
    set -eu; umask 077; d=$(mktemp -d); mkdir "$d/files" "$d/gpg"
    cat > "$d/files/vault.env"
    if [ -f /state/vault.json ]; then cp /state/vault.json "$d/files/"; else echo "{}" > "$d/files/vault.json"; fi
    printf %s "$VAULT_BACKUP_PASSPHRASE" > "$d/pass"
    tar -C "$d/files" -cf "$d/settings.tar" vault.env vault.json
    gpg --homedir "$d/gpg" --batch --quiet --pinentry-mode loopback --passphrase-file "$d/pass" \
      --symmetric --cipher-algo AES256 --output - "$d/settings.tar"' > "$out/settings.tar.gpg"

# A pipe hides a failure on its left side: open both again and look inside.
list=$(decrypt < "$out/data.tar.gpg" | tar -tf -)
for f in db.sqlite3 rsa_key.pem; do printf '%s\n' "$list" | grep -qx "$f" || { echo "the backup lacks $f" >&2; exit 1; }; done
list=$(decrypt < "$out/settings.tar.gpg" | tar -tf -)
for f in vault.env vault.json; do printf '%s\n' "$list" | grep -qx "$f" || { echo "the backup lacks $f" >&2; exit 1; }; done
echo "vault backup: $out"
