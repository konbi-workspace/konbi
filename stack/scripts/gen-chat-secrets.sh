#!/bin/sh
# Chat (compose.chat.yaml): add its missing secrets to .env. Chatto wants hex keys, so
# gen-secrets.sh can't make them. Safe to re-run: existing values are kept.
set -eu
cd "$(dirname "$0")/.."
for key in CHAT_NATS_TOKEN CHAT_COOKIE_SIGNING_SECRET CHAT_COOKIE_ENCRYPTION_SECRET CHAT_SECRET_KEY CHAT_ASSETS_SECRET CHAT_RELAY_SECRET CHAT_LIVEKIT_API_KEY CHAT_LIVEKIT_API_SECRET; do
  grep -q "^$key=..*" .env || echo "$key=$(openssl rand -hex 32)" >> .env
done
chmod 600 .env
echo "chat secrets ok"
