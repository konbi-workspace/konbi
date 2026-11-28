#!/bin/sh
# Bring the whole dev stack up from scratch (or re-converge it). Safe to re-run.
set -eu
cd "$(dirname "$0")/.."
sh scripts/gen-secrets.sh
sh scripts/gen-authelia-secrets.sh
sh scripts/gen-chat-secrets.sh
docker compose up -d lldap
echo "waiting for LLDAP..."
until docker compose ps lldap --format '{{.Status}}' | grep -q healthy; do sleep 2; done
. ./.env
until curl -fsS -o /dev/null http://127.0.0.1:17170/health; do sleep 2; done
python3 -I scripts/seed-lldap.py
sh scripts/setup-stalwart.sh
docker compose up -d --build
# Every konbi member in Bulwark's directory (Stalwart creates accounts from LLDAP on first use).
for i in $(seq 1 30); do python3 -I scripts/sync-directory.py && break; sleep 2; done
if [ -f ../../bulwark-sftpgo/bulwark-sftpgo.zip ]; then
  until curl -fsS -o /dev/null "https://mail.$BASE_DOMAIN/api/health"; do sleep 2; done
  python3 -I scripts/install-plugins.py
else
  echo "bulwark-sftpgo.zip not built: skipping plugin install (npm run package in ~/konbi/bulwark-sftpgo)"
fi
echo "stack up: https://mail.$BASE_DOMAIN  https://files.$BASE_DOMAIN  https://auth.$BASE_DOMAIN"
