#!/bin/sh
# Fill empty secrets in .env with random values. Safe to re-run: existing values are kept.
set -eu
cd "$(dirname "$0")/.."
[ -f .env ] || cp .env.example .env
# Added after some .env files were made.
for key in WEBMAIL_SIGN_IN_PASSWORD DIRECTORY_SYNC_PASSWORD; do
  grep -q "^$key=" .env || printf '\n%s=\n' "$key" >> .env
done
for key in $(grep -E '^[A-Z_]+=$' .env | cut -d= -f1); do
  val=$(openssl rand -base64 33 | tr -d '/+=\n' | cut -c1-40)
  sed -i "s|^$key=\$|$key=$val|" .env
done
chmod 600 .env
echo "secrets ok"
