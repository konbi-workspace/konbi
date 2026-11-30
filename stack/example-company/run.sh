#!/bin/sh
# The example company of the dev stack (README.md here): an invented architecture studio
# talking in Chat. With the stack running and its test users seeded:
#   sh example-company/run.sh add
#   sh example-company/run.sh remove
set -eu
cd "$(dirname "$0")/.."
case "${1:-}" in add|remove) ;; *) echo "usage: sh example-company/run.sh add|remove"; exit 2 ;; esac
inside=/tmp/example-company
docker compose ps --status running --services | grep -qx chat-service || { echo "Chat is off: python3 -I scripts/modules.py on chat"; exit 1; }
copy() { docker compose cp "$1" "chat-service:$2" >/dev/null 2>&1 || { echo "could not copy $1 into chat-service"; exit 1; }; }
docker compose exec -T chat-service mkdir -p $inside/assets
for f in story.py chat.py; do copy "example-company/$f" "$inside/$f"; done
if [ "$1" = add ]; then
  assets=$(mktemp -d "${TMPDIR:-/tmp}/konbi-company.XXXXXX"); chmod 777 "$assets"
  docker run --rm -v "$PWD/example-company:/x:ro" -v "$assets:/out" -e PYTHONDONTWRITEBYTECODE=1 mcr.microsoft.com/playwright/python:v1.55.0-noble \
    sh -c "pip -q install playwright==1.55.0 >/dev/null 2>&1; python3 /x/assets.py /out"
  copy "$assets/." "$inside/assets/"
  set -- add $inside/assets
fi
docker compose exec -T -e PYTHONDONTWRITEBYTECODE=1 chat-service python3 $inside/chat.py "$@"
