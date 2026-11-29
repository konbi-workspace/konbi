#!/bin/sh
# Browser check of shared vaults (tests/e2e_vault_shared.py), on the dev stack. alice and bob
# must have no vault; it makes alice the vault's owner for the run, disables bob's account
# when the check asks (someone who left), then deletes both and puts VAULT_OWNER back.
#   sh tests/run_vault_shared.sh [output directory [check]]
# `check` runs another one that needs the same setting, such as e2e_vault_tour.py.
set -eu
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
out=${1:-$(mktemp -d)}; mkdir -p "$out"; chmod 777 "$out"
check=${2:-e2e_vault_shared.py}
[ ! -f ../../bulwark-vault/manifest.json ] || cp ../../bulwark-vault/manifest.json "$out/"
vault() { docker compose exec -T vault-service python3 - "$@"; }
restart() {
  VAULT_OWNER="$1" docker compose up -d --no-deps vaultwarden vault-service >/dev/null 2>&1
  for s in vaultwarden vault-service; do
    for _ in $(seq 1 60); do [ "$(docker inspect -f '{{.State.Health.Status}}' "$(docker compose ps -q $s)")" = healthy ] && break; sleep 2; done
  done
}
empty() { for who in bob alice; do vault "$who@${MAIL_DOMAIN}" --with-shared < scripts/delete-vault.py 2>&1 | grep -vi "no vault" || true; done; }
owner=${VAULT_OWNER:-}
trap 'empty; restart "$owner"' EXIT
empty
restart "alice@${MAIL_DOMAIN}"
docker run --rm --network konbi_default -e BASE_DOMAIN -e TEST_USER_PASSWORD -v "$PWD/tests:/tests:ro" -v "$out:/out" \
  -e CHECK="$check" mcr.microsoft.com/playwright/python:v1.55.0-noble sh -c 'pip -q install playwright==1.55.0 >/dev/null 2>&1; timeout 420 python -u "/tests/$CHECK"' &
run=$!
while kill -0 $run 2>/dev/null; do
  if [ -f "$out/want-leaver" ] && [ ! -f "$out/leaver-done" ]; then
    printf '%s\n' 'import os,sys; sys.path.insert(0,"/app"); import service as vs' \
      'vw=vs.Vaultwarden("http://vaultwarden:80",os.environ["VAULT_ADMIN_TOKEN"]); vw.disable(vw.by_mail(sys.argv[1])["id"])' \
      | vault "bob@${MAIL_DOMAIN}"
    touch "$out/leaver-done"
  fi
  sleep 1
done
echo "screenshots: $out"
wait $run
