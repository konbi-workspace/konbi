#!/bin/sh
# Apply stalwart/plan-*.ndjson.tmpl to Stalwart declaratively:
# stop it, start it in recovery mode, apply the plans with stalwart-cli, start it normally.
# Safe to re-run (plans use upsert/update).
set -eu
cd "$(dirname "$0")/.."
. ./.env
CLI_IMAGE=stalwartlabs/cli:1.0.14
NET=konbi_default
TMP=$(mktemp -d); trap 'rm -rf "$TMP"; docker rm -f stalwart-recovery >/dev/null 2>&1 || true' EXIT

docker compose stop stalwart >/dev/null 2>&1 || true
docker rm -f stalwart-recovery >/dev/null 2>&1 || true
docker compose run -d --name stalwart-recovery --no-deps \
  -e STALWART_RECOVERY_MODE=1 -e STALWART_RECOVERY_ADMIN="admin:$STALWART_RECOVERY_PASSWORD" stalwart >/dev/null
for i in $(seq 1 30); do
  docker run --rm --network $NET curlimages/curl:8.10.1 -fs http://stalwart-recovery:8080/healthz/live >/dev/null 2>&1 && break
  sleep 1
done

for tmpl in stalwart/plan-*.ndjson.tmpl; do
  name=$(basename "$tmpl" .tmpl)
  python3 -I scripts/render.py "$tmpl" > "$TMP/$name"
  echo "== $name"
  docker run --rm --network $NET -v "$TMP/$name:/plan.ndjson:ro" \
    -e STALWART_URL=http://stalwart-recovery:8080 -e STALWART_USER=admin -e STALWART_PASSWORD="$STALWART_RECOVERY_PASSWORD" \
    $CLI_IMAGE --no-color apply --file /plan.ndjson | tail -n +2
done

docker rm -f stalwart-recovery >/dev/null
docker compose up -d stalwart >/dev/null
echo "stalwart: config applied and restarted"
