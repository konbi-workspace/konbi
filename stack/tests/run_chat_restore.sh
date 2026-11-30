#!/bin/sh
# Chat's backup, tried: writes a message, backs the running Chat up, restores into a
# throwaway stack (project "chatrestore", its own volumes, nothing published), checks the
# message and the accounts there, and removes it all. Posts one message in "general".
set -eu
cd "$(dirname "$0")/.."
. ./.env
work=$(mktemp -d); chmod 700 "$work"
throwaway() { docker compose -p chatrestore --env-file "$work/env" -f compose.yaml -f compose.chat.yaml "$@"; }
cleanup() { [ -f "$work/env" ] && throwaway down -v >/dev/null 2>&1; rm -rf "$work"; }
trap cleanup EXIT
mark="restore check $(date -u +%s)"
inside() { "$@" exec -T -e MARK="$mark" chat-service python - "$MODE" < tests/check_chat_restore.py; }

MODE=write; inside docker compose
sh scripts/backup-chat.sh "$work/backups"
backup=$(ls -d "$work"/backups/*/)

# The throwaway stack's .env has none of Chat's settings: they come out of the backup.
# Nor the lines that open calls: the throwaway stack takes no fixed address and no port.
grep -vE '^(CHAT_|LLDAP_CHAT_|CALLS_|COMPOSE_FILE=)' .env > "$work/env"
unset $(grep -oE '^(CHAT_|LLDAP_CHAT_)[A-Z_]*' .env)
export CHAT_BACKUP_PASSPHRASE="$(sed -n 's/^CHAT_BACKUP_PASSPHRASE=//p' .env)"
COMPOSE="docker compose -p chatrestore --env-file $work/env -f compose.yaml -f compose.chat.yaml" ENV_FILE="$work/env" sh scripts/restore-chat.sh "$backup" --replace
set -a; . "$work/env"; set +a
throwaway up -d --no-deps chatto >/dev/null 2>&1
until [ "$(docker inspect -f '{{.State.Health.Status}}' chatrestore-chatto-1)" = healthy ]; do
  [ "$(docker inspect -f '{{.State.Running}}' chatrestore-chatto-1)" = true ] || { throwaway logs chatto | tail -20; exit 1; }
  sleep 2
done
throwaway run --rm --no-deps -T -e MARK="$mark" chat-service python - read < tests/check_chat_restore.py
