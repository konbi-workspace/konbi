#!/bin/sh
# Chat (compose.chat.yaml, service chat-subjects): Chatto matches an Authelia sign-in by
# Authelia's identifier for the person (the token's "sub"), which only Authelia's storage
# knows. This makes the identifiers of Chat's members, listed by chat_connect.py in
# $DIR/members, and exports them all to $DIR/identifiers.yml for it to link. It has no network.
set -u
DIR=/run/chat-subjects
authelia_ids() { authelia storage user identifiers "$@" --config /etc/chat/authelia-storage.yml >/dev/null; }
while :; do
  members=$(cat "$DIR/members" 2>/dev/null)
  case $members in
    '') ;;
    *[!A-Za-z0-9._@,-]*) echo "chat subjects: unexpected member list, left alone" ;;
    *) authelia_ids generate --users="$members" ;;               # people who have one are skipped
  esac
  rm -f "$DIR/identifiers.new"
  if authelia_ids export --file "$DIR/identifiers.new"; then    # fails while there are none
    chmod 644 "$DIR/identifiers.new" && mv -f "$DIR/identifiers.new" "$DIR/identifiers.yml"
  fi
  sleep "${CHAT_SYNC_SECONDS:-300}"
done
