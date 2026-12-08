#!/bin/sh
# Every service of compose.yaml keeps its log small (a log left alone fills a small server's disk).
cd "$(dirname "$0")/.."
services=$(awk '/^services:/{s=1;next} /^[a-z]/{s=0} s&&/^  [a-z0-9-]+:$/' compose.yaml | wc -l)
logged=$(grep -c '^    logging: \*logs$' compose.yaml)
[ "$services" -gt 0 ] && [ "$services" = "$logged" ] || { echo "FAIL: $services services, $logged with a log limit" >&2; exit 1; }
echo "ok: $services services, all with a log limit"
