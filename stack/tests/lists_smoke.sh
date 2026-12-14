#!/bin/sh
# Lists' service end to end, in a container of its own (build it first: docker build -t konbi-lists-service:1.2.0 lists-service).
set -eu
cd "$(dirname "$0")"
s=$(printf 'p%.0s' $(seq 40))
id=$(docker run -d --rm -p 127.0.0.1:18491:8090 -e LISTS_PROVISION_SECRET="$s" -e MAIL_DOMAIN=x.test -e LISTS_ADMINS=boss@x.test --tmpfs /pb_data:uid=65534 konbi-lists-service:1.2.0)
trap 'docker rm -f "$id" >/dev/null' EXIT
for i in $(seq 30); do curl -sf http://127.0.0.1:18491/api/health >/dev/null && break; sleep 1; done
python3 -I lists_smoke.py http://127.0.0.1:18491 || { docker logs "$id" | tail -20; exit 1; }
