#!/bin/sh
# Files Authelia reads from ./secrets: the OIDC signing key and the hashed SFTPGo, Immich and Penpot client secrets.
set -eu
cd "$(dirname "$0")/.."
. ./.env
mkdir -p secrets && chmod 711 secrets   # Authelia runs as 65534 (PUID): it must reach its files by name; no listing
[ -f secrets/oidc-jwks.pem ] || openssl genrsa -out secrets/oidc-jwks.pem 2048 2>/dev/null
docker run --rm authelia/authelia:4.39.28 authelia crypto hash generate pbkdf2 --variant sha512 --password "$SFTPGO_OIDC_CLIENT_SECRET" \
  | sed -n 's/^Digest: //p' > secrets/sftpgo-oidc-secret.hash
docker run --rm authelia/authelia:4.39.28 authelia crypto hash generate pbkdf2 --variant sha512 --password "$IMMICH_OIDC_CLIENT_SECRET" \
  | sed -n 's/^Digest: //p' > secrets/immich-oidc-secret.hash
docker run --rm authelia/authelia:4.39.28 authelia crypto hash generate pbkdf2 --variant sha512 --password "$PENPOT_OIDC_CLIENT_SECRET" \
  | sed -n 's/^Digest: //p' > secrets/penpot-oidc-secret.hash
chmod 644 secrets/*   # read by the authelia container user
echo "authelia secrets ok"
