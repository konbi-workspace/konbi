#!/bin/sh
# Chat's memory under load (chat_load.yaml): starts a throwaway Chat, samples each
# container's memory in every phase, prints the peaks and removes it all.
# PEOPLE and MESSAGES change the size (50 and 5000).
set -eu
cd "$(dirname "$0")"
LOAD_SECRET=$(openssl rand -hex 32); export LOAD_SECRET
log=$(mktemp); samples=$(mktemp)
trap 'docker compose -f chat_load.yaml down -v >/dev/null 2>&1; rm -f "$log" "$samples"' EXIT
docker compose -f chat_load.yaml up -d >/dev/null 2>&1
docker logs -f chatload-load-1 > "$log" 2>&1 &
follow=$!
while ! grep -q 'PHASE end' "$log"; do
  if [ -z "$(docker compose -f chat_load.yaml ps -q --status running load)" ]; then break; fi
  phase=$(grep -o 'PHASE [a-z]*' "$log" | tail -1 | cut -d' ' -f2)
  docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' | grep '^chatload-' | sed "s/^/${phase:-start} /" >> "$samples"
done
data=$(docker compose -f chat_load.yaml exec -T nats du -sk /data | cut -f1)
wait $follow 2>/dev/null || true
grep -vE '^(PHASE|Task|task:) ' "$log" | tail -25
python3 -I - "$samples" <<'PY'
import re, sys
peak, order = {}, []
for line in open(sys.argv[1]):
    phase, name, used = line.split()[:3]
    m = re.match(r"([\d.]+)(KiB|MiB|GiB)", used)
    mib = float(m[1]) * {"KiB": 1 / 1024, "MiB": 1, "GiB": 1024}[m[2]]
    service = name.split("-")[1]
    if phase not in order: order.append(phase)
    peak[service, phase] = max(peak.get((service, phase), 0), mib)
print("peak MiB      " + "".join(f"{p:>11}" for p in order))
for s in ("chatto", "nats", "relay"):
    print(f"{s:<14}" + "".join(f"{peak.get((s, p), 0):>11.0f}" for p in order))
PY
echo "NATS data on disk: $data KiB"
grep -q 'PHASE end' "$log"
