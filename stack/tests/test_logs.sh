#!/bin/sh
# Logs are kept (README, "Logs"): every service logs to the journal (which outlives the container and is
# bounded by prepare-server.sh), Caddy logs every visit of every site, Stalwart logs to its output.
cd "$(dirname "$0")/.."
fail() { echo "FAIL: $*" >&2; exit 1; }
services=$(awk '/^services:/{s=1;next} /^[a-z]/{s=0} s&&/^  [a-z0-9-]+:$/' compose.yaml | wc -l)
logged=$(grep -c '^    logging: \*logs$' compose.yaml)
[ "$services" -gt 0 ] && [ "$services" = "$logged" ] || fail "$services services, $logged with the shared log setting"
grep -A2 '^x-logs: &logs' compose.yaml | grep -q 'driver: journald' || fail "x-logs is not journald: a container's log would go with the container"
sites=$(grep -c '^[^[:space:]#(}].*{$' caddy/Caddyfile)
visits=$(grep -c '^	import access$' caddy/Caddyfile)
[ "$sites" -gt 0 ] && [ "$sites" = "$visits" ] || fail "$sites Caddy sites, $visits with the access log"
grep -q '"object":"Tracer"' stalwart/plan-1-base.ndjson.tmpl || fail "Stalwart has no tracer: it logs nothing"
grep -q 'MaxRetentionSec=' scripts/prepare-server.sh || fail "the journal has no retention (prepare-server.sh)"
echo "ok: $services services logged to the journal, $sites sites with an access log, Stalwart traced"
