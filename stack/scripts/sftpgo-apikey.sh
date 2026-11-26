#!/bin/sh
# Issue an SFTPGo API key (scope: user) for the Bulwark SFTPGo plugin (v1 auth).
# Usage: scripts/sftpgo-apikey.sh <username>
# Prints the key once (SFTPGo only keeps its hash). Issuing a new key deletes the
# user's previous "Bulwark Mail" keys, so there is one per user.
set -eu
cd "$(dirname "$0")/.."
. ./.env
U=${1:?usage: $0 <username>}
case "$U" in *[!a-z0-9._-]*) echo "bad username" >&2; exit 1;; esac
NAME="Bulwark Mail"
curl() { docker run --rm -i --network konbi_default curlimages/curl:8.10.1 -sS "$@"; }
TOKEN=$(curl -u "admin:$SFTPGO_ADMIN_PASSWORD" http://sftpgo:8080/api/v2/token | sed -n 's/.*"access_token":"\([^"]*\)".*/\1/p')
[ -n "$TOKEN" ] || { echo "admin sign-in to SFTPGo failed" >&2; exit 1; }
AUTH="Authorization: Bearer $TOKEN"
# The user must exist (sftpgo-hooks creates it on first login) and allow API keys.
USER_JSON=$(curl -H "$AUTH" "http://sftpgo:8080/api/v2/users/$U")
echo "$USER_JSON" | grep -q '"username"' || { echo "no SFTPGo user $U yet: sign in once at https://files.$BASE_DOMAIN" >&2; exit 1; }
echo "$USER_JSON" | python3 -I -c 'import sys,json;u=json.load(sys.stdin);u.setdefault("filters",{})["allow_api_key_auth"]=True;print(json.dumps(u))' \
  | curl -H "$AUTH" -H 'Content-Type: application/json' -X PUT --data-binary @- "http://sftpgo:8080/api/v2/users/$U" >/dev/null
# Delete this user's earlier plugin keys.
for id in $(curl -H "$AUTH" "http://sftpgo:8080/api/v2/apikeys?limit=500" | python3 -I -c '
import sys, json
for k in json.load(sys.stdin):
    if k.get("user") == sys.argv[1] and k.get("name", "").startswith("Bulwark Mail"): print(k["id"])' "$U"); do
  curl -H "$AUTH" -X DELETE "http://sftpgo:8080/api/v2/apikeys/$id" >/dev/null
done
printf '{"name":"%s","scope":2,"user":"%s","description":"bulwark-sftpgo plugin, issued %s"}' "$NAME" "$U" "$(date +%F)" \
  | curl -H "$AUTH" -H 'Content-Type: application/json' --data-binary @- http://sftpgo:8080/api/v2/apikeys \
  | python3 -I -c 'import sys,json;r=json.load(sys.stdin);print(r["key"]) if r.get("key") else sys.exit("SFTPGo: "+json.dumps(r))'
