#!/bin/sh
# Chat: add its missing secrets to .env. Chatto wants hex keys, so
# gen-secrets.sh can't make them. Safe to re-run: existing values are kept. Also writes the
# hash of Chat's Authelia client secret, which Authelia reads from ./secrets.
set -eu
cd "$(dirname "$0")/.."
for key in CHAT_NATS_TOKEN CHAT_COOKIE_SIGNING_SECRET CHAT_COOKIE_ENCRYPTION_SECRET CHAT_SECRET_KEY CHAT_ASSETS_SECRET CHAT_RELAY_SECRET CHAT_LIVEKIT_API_KEY CHAT_LIVEKIT_API_SECRET CHAT_OIDC_SECRET LLDAP_CHAT_BIND_PASSWORD CHAT_BACKUP_PASSPHRASE; do
  grep -q "^$key=..*" .env || echo "$key=$(openssl rand -hex 32)" >> .env
done
# Chat's own key for browser push (VAPID, a P-256 pair in base64url), separate from mail's.
if ! grep -q "^CHAT_VAPID_PRIVATE_KEY=..*" .env; then
  der=$(mktemp); trap 'rm -f "$der"' EXIT
  openssl ecparam -name prime256v1 -genkey -noout -outform DER -out "$der"
  b64url() { base64 -w0 | tr '+/' '-_' | tr -d '='; }
  # The DER form holds the 32-byte private number from byte 8 and ends with the 65-byte public point.
  private=$(dd if="$der" bs=1 skip=7 count=32 status=none | b64url)
  public=$(tail -c 65 "$der" | b64url)
  [ "${#private}" = 43 ] && [ "${#public}" = 87 ] || { echo "could not make the push key" >&2; exit 1; }
  sed -i '/^CHAT_VAPID_/d' .env
  printf 'CHAT_VAPID_PUBLIC_KEY=%s\nCHAT_VAPID_PRIVATE_KEY=%s\n' "$public" "$private" >> .env
fi
chmod 600 .env
. ./.env
mkdir -p secrets
docker run --rm authelia/authelia:4.39.28 authelia crypto hash generate pbkdf2 --variant sha512 --password "$CHAT_OIDC_SECRET" \
  | sed -n 's/^Digest: //p' > secrets/chat-oidc-secret.hash
chmod 644 secrets/chat-oidc-secret.hash
echo "chat secrets ok"
