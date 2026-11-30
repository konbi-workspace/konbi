#!/bin/sh
# Puts a Chat backup (scripts/backup-chat.sh) back. It REPLACES Chat's messages, files,
# accounts and the account service's state, and Chat's lines in .env (the file is copied to
# .env.before-restore first). Usage, from a stack with Chat stopped or never started:
#   CHAT_BACKUP_PASSPHRASE=... sh scripts/restore-chat.sh <backup directory> --replace
# COMPOSE and ENV_FILE choose another stack (tests/run_chat_restore.sh restores into a
# throwaway one). Afterwards: docker compose up -d
set -eu
here=$(pwd); cd "$(dirname "$0")/.."
[ $# = 2 ] && [ "$2" = --replace ] || { echo "usage: sh scripts/restore-chat.sh <backup directory> --replace" >&2; exit 2; }
from=$1; case $from in /*) ;; *) from=$here/$from ;; esac
[ -n "${COMPOSE:-}" ] || grep -qE '^COMPOSE_FILE=([^#]*:)?compose\.chat\.yaml(:|$)' .env || { echo "Chat is off: python3 -I scripts/modules.py on chat" >&2; exit 1; }
COMPOSE=${COMPOSE:-docker compose}
ENV_FILE=${ENV_FILE:-.env}
[ -n "${CHAT_BACKUP_PASSPHRASE:-}" ] || { printf 'passphrase of the backup: '; stty -echo; read -r CHAT_BACKUP_PASSPHRASE; stty echo; echo; }
export CHAT_BACKUP_PASSPHRASE
for f in chat.tar.gz.age settings.tar.gpg; do [ -s "$from/$f" ] || { echo "$from/$f is missing" >&2; exit 1; }; done
umask 077
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT

$COMPOSE stop chat-relay chat-service chatto >/dev/null 2>&1 || true

# 1. Settings first: the services must start with the secrets the data was made with.
$COMPOSE run --rm --no-deps -T -e CHAT_BACKUP_PASSPHRASE chat-service sh -c '
  set -eu; umask 077; d=$(mktemp -d); mkdir "$d/gpg"; printf %s "$CHAT_BACKUP_PASSPHRASE" > "$d/pass"; cat > "$d/in"
  gpg --homedir "$d/gpg" --batch --quiet --pinentry-mode loopback --passphrase-file "$d/pass" --decrypt "$d/in"' \
  < "$from/settings.tar.gpg" > "$work/settings.tar"
tar -C "$work" -xf "$work/settings.tar" chat.env chat.json
cp "$ENV_FILE" "$ENV_FILE.before-restore"
{ grep -vE '^(CHAT_|LLDAP_CHAT_)' "$ENV_FILE.before-restore" || true
  grep '^CHAT_BACKUP_PASSPHRASE=' "$ENV_FILE.before-restore" || echo "CHAT_BACKUP_PASSPHRASE=$CHAT_BACKUP_PASSPHRASE"
  cat "$work/chat.env"; } > "$ENV_FILE"
chmod 600 "$ENV_FILE" "$ENV_FILE.before-restore"
# Compose prefers the shell's variables to the file's.
set -a; . "$work/chat.env"; set +a
echo "settings restored"

# 2. The account service's state.
$COMPOSE run --rm --no-deps -T chat-service sh -c 'umask 077; cat > /state/chat.json' < "$work/chat.json"
echo "account state restored"

# 3. Chatto's data, into NATS, with Chatto stopped.
$COMPOSE up -d chat-init >/dev/null 2>&1
# The search index is of the messages being replaced: Chatto makes it again.
$COMPOSE run --rm --no-deps -T --entrypoint find chat-init /var/chat-search -mindepth 1 -delete
$COMPOSE up -d --no-deps chat-nats >/dev/null 2>&1
cp "$from/chat.tar.gz.age" "$work/"; chmod 755 "$work"; chmod 644 "$work/chat.tar.gz.age"    # already encrypted
printf '%s\n' "$CHAT_BACKUP_PASSPHRASE" | $COMPOSE run --rm --no-deps -T -v "$work/chat.tar.gz.age:/backup/chat.tar.gz.age:ro" \
  chatto restore /backup/chat.tar.gz.age --conflict overwrite --passphrase-stdin
echo "chat restored from $from"
