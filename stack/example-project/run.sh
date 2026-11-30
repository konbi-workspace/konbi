#!/bin/sh
# The example project of the dev stack (README.md here): one project with emails, files,
# photos, tasks, events, contacts and a conversation. With the stack running and its test
# users seeded:
#   sh example-project/run.sh add
#   sh example-project/run.sh remove
set -eu
cd "$(dirname "$0")/.."
case "${1:-}" in add|remove) ;; *) echo "usage: sh example-project/run.sh add|remove"; exit 2 ;; esac
inside=/tmp/example-project
# Copies the scripts (and, to add, the assets) into a service, then runs one there.
run() {
  service=$1; script=$2; shift 2
  docker compose exec -T "$service" mkdir -p $inside/assets
  for f in story.py "$script"; do docker compose cp "example-project/$f" "$service:$inside/$f" >/dev/null 2>&1; done
  if [ -n "${assets:-}" ]; then docker compose cp "$assets/." "$service:$inside/assets/" >/dev/null 2>&1; fi
  docker compose exec -T -e PYTHONDONTWRITEBYTECODE=1 "$service" python3 "$inside/$script" "$@"
}
# The conversation, only where Chat is on.
chat() {
  if docker compose ps --status running --services | grep -qx chat-service; then run chat-service chat.py "$@"
  else echo "Chat is off: no conversation"; fi
}
if [ "$1" = add ]; then
  assets=$(mktemp -d "${TMPDIR:-/tmp}/konbi-example.XXXXXX"); chmod 777 "$assets"
  docker run --rm -v "$PWD/example-project:/x:ro" -v "$assets:/out" -e PYTHONDONTWRITEBYTECODE=1 mcr.microsoft.com/playwright/python:v1.55.0-noble \
    sh -c "pip -q install playwright==1.55.0 >/dev/null 2>&1; python3 /x/assets.py /out"
  run sftpgo-hooks seed.py add $inside/assets
  chat add $inside/assets
else
  chat remove
  run sftpgo-hooks seed.py remove
fi
