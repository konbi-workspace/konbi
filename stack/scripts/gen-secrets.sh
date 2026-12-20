#!/bin/sh
# Fill empty secrets in .env with random values. Safe to re-run: existing values are kept.
# IMMICH_ADMIN_API_KEY stays empty: Immich makes it (scripts/setup-immich.py).
# DRIVE_NETWORK_HOSTS stays empty: a setting, not a secret.
set -eu
cd "$(dirname "$0")/.."
[ -f .env ] || cp .env.example .env
# Secrets added to .env.example after this .env was made.
for key in $(grep -E '^[A-Z_]+=$' .env.example | cut -d= -f1); do
  grep -q "^$key=" .env || printf '\n%s=\n' "$key" >> .env
done
# Earlier versions filled DRIVE_NETWORK_HOSTS too: take that random value out again (no "host:port" in it).
sed -i -E 's/^DRIVE_NETWORK_HOSTS=[A-Za-z0-9]{30,40}$/DRIVE_NETWORK_HOSTS=/' .env
for key in $(grep -E '^[A-Z_]+=$' .env | cut -d= -f1 | grep -v -x -e IMMICH_ADMIN_API_KEY -e IMMICH_BACKUP_API_KEY -e DRIVE_NETWORK_HOSTS); do
  val=$(openssl rand -base64 33 | tr -d '/+=\n' | cut -c1-40)
  sed -i "s|^$key=\$|$key=$val|" .env
done
chmod 600 .env
sh scripts/vault-admin-hash.sh
echo "secrets ok"
