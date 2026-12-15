#!/bin/sh
# Put what is committed here on a server, in one go: rollback copy there, konbi's images, the
# plugins' zips (those not built here are taken from the server as they are), up.sh, then a check
# that every container runs and none is unhealthy. Never touches the server's .env or data.
# Usage: scripts/deploy.sh <ssh host> [label]     (label names the rollback folder; last 3 are kept)
# Needs the zip of each plugin you changed, built beside this repository (npm run package there).
set -eu
[ $# -ge 1 ] || { echo "usage: scripts/deploy.sh <ssh host> [label]" >&2; exit 2; }
host=$1; label=${2:-deploy}
cd "$(dirname "$0")/.."
root=$(cd ../.. && pwd)
PLUGINS_DIR=${KONBI_PLUGINS:-$root/konbi-plugins/plugins}   # the plugins live together in konbi-plugins
[ -z "$(git status --porcelain -- .)" ] || { echo "uncommitted changes in stack/: commit them first (only what is committed is sent)" >&2; exit 1; }

# The hooks image: rebuilt from the sources here (a cache hit when nothing changed).
docker build -q -t konbi-sftpgo-hooks sftpgo-hooks >/dev/null

# A plugin whose zip isn't here is the server's own: fetch it to send it back unchanged.
fetched=
cleanup() { for n in $fetched; do rm -f "$PLUGINS_DIR/$n/$n.zip"; rmdir "$PLUGINS_DIR/$n" 2>/dev/null || true; done; }   # the zip only: never a plugin's sources
trap cleanup EXIT
for n in bulwark-sftpgo bulwark-immich bulwark-admin bulwark-account; do
  [ -f "$PLUGINS_DIR/$n/$n.zip" ] && continue
  mkdir -p "$PLUGINS_DIR/$n"; fetched="$fetched $n"
  scp -q "$host:konbi/stack/plugins/$n.zip" "$PLUGINS_DIR/$n/" || { echo "no zip of $n here or on the server" >&2; exit 1; }
done

stamp=rollback-$(date +%Y%m%d-%H%M)-$label
ssh "$host" "cd konbi && mkdir -p $stamp && cp -a stack/compose.yaml stack/plugins $stamp/ 2>/dev/null; ls -d rollback-* | sort | head -n -3 | xargs -r rm -rf"
echo "rollback copy on the server: ~/konbi/$stamp (the former images stay there too)"

./scripts/send.sh "$host"
timeout 300 ssh "$host" 'cd konbi/stack && ./scripts/up.sh' | grep -i "plugin \|stack up\|error" || true

# Every container up, none unhealthy: allowed a minute to settle.
ok=
for _ in 1 2 3 4 5 6; do
  sleep 10
  bad=$(ssh "$host" 'docker ps -a --format "{{.Names}} {{.Status}}" | grep -v "^[^ ]* Up" ; docker ps --filter health=unhealthy --filter health=starting --format "{{.Names}} not healthy"' || true)
  [ -z "$bad" ] && { ok=1; break; }
done
if [ -n "$ok" ]; then echo "deployed: all containers up and healthy ($host)"; else echo "CHECK: $bad" >&2; exit 1; fi
