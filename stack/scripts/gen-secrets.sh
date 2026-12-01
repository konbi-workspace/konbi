#!/bin/sh
# Fill empty secrets in .env with random values. Safe to re-run: existing values are kept.
# IMMICH_ADMIN_API_KEY stays empty: Immich makes it (scripts/setup-immich.py).
set -eu
cd "$(dirname "$0")/.."
[ -f .env ] || cp .env.example .env
# Secrets added to .env.example after this .env was made.
for key in $(grep -E '^[A-Z_]+=$' .env.example | cut -d= -f1); do
  grep -q "^$key=" .env || printf '\n%s=\n' "$key" >> .env
done
for key in $(grep -E '^[A-Z_]+=$' .env | cut -d= -f1 | grep -v -x IMMICH_ADMIN_API_KEY); do
  val=$(openssl rand -base64 33 | tr -d '/+=\n' | cut -c1-40)
  sed -i "s|^$key=\$|$key=$val|" .env
done
chmod 600 .env
echo "secrets ok"
