#!/bin/sh
# Bring the whole dev stack up from scratch (or re-converge it). Safe to re-run.
set -eu
cd "$(dirname "$0")/.."
sh scripts/gen-secrets.sh
sh scripts/gen-authelia-secrets.sh
docker compose up -d caddy lldap
echo "waiting for LLDAP..."
until docker compose ps lldap --format '{{.Status}}' | grep -q healthy; do sleep 2; done
. ./.env
until curl -fsS -o /dev/null "https://ldap.$BASE_DOMAIN/health" 2>/dev/null || curl -fsS -o /dev/null "https://ldap.$BASE_DOMAIN/" 2>/dev/null; do sleep 2; done
python3 -I scripts/seed-lldap.py
sh scripts/setup-stalwart.sh
docker compose up -d --build
echo "stack up: https://mail.$BASE_DOMAIN  https://files.$BASE_DOMAIN  https://auth.$BASE_DOMAIN"
