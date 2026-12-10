#!/bin/sh
# Vaultwarden stores the admin token as an Argon2id hash. Writes VAULT_ADMIN_TOKEN_HASH in
# .env from VAULT_ADMIN_TOKEN when it is missing or empty. The token is passed on standard
# input, so it never shows in a process list. After changing the token, empty the hash.
set -eu
cd "$(dirname "$0")/.."
grep -qE "^VAULT_ADMIN_TOKEN=.{32,}" .env || exit 0
grep -qE "^VAULT_ADMIN_TOKEN_HASH='\\\$argon2" .env && exit 0
salt=$(openssl rand -base64 24 | tr -d '/+=\n')
hash=$(sed -n 's/^VAULT_ADMIN_TOKEN=//p' .env | tr -d '\n' | docker run --rm -i alpine:3.22 \
  sh -c "apk add -q --no-cache argon2 && argon2 '$salt' -id -k 65540 -t 3 -p 4 -e")
case "$hash" in '$argon2id$'*) ;; *) echo "could not hash the vault's admin token" >&2; exit 1;; esac
grep -v '^VAULT_ADMIN_TOKEN_HASH=' .env > .env.new
printf "VAULT_ADMIN_TOKEN_HASH='%s'\n" "$hash" >> .env.new
chmod 600 .env.new
mv .env.new .env
echo "vault admin token hashed"
