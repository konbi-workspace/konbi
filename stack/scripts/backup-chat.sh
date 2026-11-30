#!/bin/sh
# Chat's backup, while it runs. Usage: sh scripts/backup-chat.sh [directory]  (backups/chat)
# Makes <directory>/<time>/ with two encrypted files:
#   chat.tar.gz.age    messages, files, accounts and message keys (chatto backup)
#   settings.tar.gpg   Chat's lines of .env and the account service's state (account passwords)
# Both need CHAT_BACKUP_PASSPHRASE (.env). Keep the backups AND a copy of that passphrase
# off this server: without it they can't be opened, and the server's copy is lost with it.
set -eu
here=$(pwd); cd "$(dirname "$0")/.."
. ./.env
case ":${COMPOSE_FILE:-}:" in *:compose.chat.yaml:*) ;; *) echo "Chat is off: python3 -I scripts/modules.py on chat" >&2; exit 1 ;; esac
[ -n "${CHAT_BACKUP_PASSPHRASE:-}" ] || { echo "no CHAT_BACKUP_PASSPHRASE in .env: run scripts/gen-chat-secrets.sh" >&2; exit 1; }
export CHAT_BACKUP_PASSPHRASE
umask 077
base=${1:-$PWD/backups/chat}; case $base in /*) ;; *) base=$here/$base ;; esac
out=$base/$(date -u +%Y%m%dT%H%M%SZ)
mkdir -p "$out"
trap 'status=$?; [ $status = 0 ] || rm -rf "$out"; exit $status' EXIT

# As the caller, so the archive is theirs. The passphrase goes in on standard input.
printf '%s\n' "$CHAT_BACKUP_PASSPHRASE" | docker compose run --rm --no-deps -T --user "$(id -u):$(id -g)" -v "$out:/backup" \
  chatto backup --include-keys --encrypt --passphrase-stdin --output /backup/chat.tar.gz.age >"$out/chatto.log" 2>&1 \
  || { cat "$out/chatto.log" >&2; exit 1; }
rm "$out/chatto.log"

grep -E '^(CHAT_|LLDAP_CHAT_)' .env | grep -v '^CHAT_BACKUP_PASSPHRASE=' |
  docker compose run --rm --no-deps -T -e CHAT_BACKUP_PASSPHRASE chat-service sh -c '
    set -eu; umask 077; d=$(mktemp -d); mkdir "$d/files" "$d/gpg"
    cat > "$d/files/chat.env"; cp /state/chat.json "$d/files/"
    printf %s "$CHAT_BACKUP_PASSPHRASE" > "$d/pass"
    tar -C "$d/files" -cf "$d/settings.tar" chat.env chat.json
    gpg --homedir "$d/gpg" --batch --quiet --pinentry-mode loopback --passphrase-file "$d/pass" \
      --symmetric --cipher-algo AES256 --output - "$d/settings.tar"' > "$out/settings.tar.gpg"

for f in chat.tar.gz.age settings.tar.gpg; do [ -s "$out/$f" ] || { echo "$f is empty" >&2; exit 1; }; done
echo "chat backup: $out"
