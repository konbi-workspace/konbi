#!/bin/sh
# Bring the stack to a server over SSH: the configuration as committed (HEAD), konbi's own
# images as they are here, and the plugins' zips built next to this repository. The server's
# .env, secrets and data are left alone. Then, there: scripts/up.sh.
# Usage: scripts/send.sh <ssh host>     (the server's folder: ~/konbi/stack)
# The server: prepared by scripts/prepare-server.sh.
set -eu
[ $# = 1 ] || { echo "usage: scripts/send.sh <ssh host>" >&2; exit 2; }
host=$1
cd "$(dirname "$0")/.."
# What a server runs: no tests, no sources of images, nothing of the dev server.
FILES="README.md .env.example compose.yaml authelia caddy edentext icons scripts signin stalwart vpn chat meet switch"

plugins=
# The plugins live together in konbi-plugins (plugins/<name>/); KONBI_PLUGINS names another place.
PLUGINS_DIR=${KONBI_PLUGINS:-$(pwd)/../../konbi-plugins/plugins}
for name in bulwark-sftpgo bulwark-immich bulwark-admin bulwark-account bulwark-vault bulwark-vpn bulwark-backup bulwark-news bulwark-chatto bulwark-weather bulwark-booking bulwark-tags bulwark-pomodoro bulwark-motsmeles bulwark-events; do
  zip=$PLUGINS_DIR/$name/$name.zip
  [ -f "$zip" ] || { echo "missing: $zip (npm run package there)" >&2; exit 1; }
  plugins="$plugins $zip"
done
# konbi's own images, as compose.yaml names them (a server may take another webmail: .env).
# (not those of services under a `profiles:`: set aside, like lists)
images=$(awk '/^  [A-Za-z0-9_-]+:[ ]*$/ {if(img!="" && !prof) print img; img=""; prof=0; next} /^[^ ]/ {if(img!="" && !prof) print img; img=""; prof=0} /^    profiles:/ {prof=1} /^    image:/ {img=$2} END{if(img!="" && !prof) print img}' compose.yaml | sed -n -e 's/^\(konbi-[^ ]*\).*/\1/p' -e 's/^\${BULWARK_IMAGE:-\([^}]*\)}.*/\1/p' | sort -u)
[ "$(echo "$images" | wc -l)" = 10 ] || { echo "expected konbi's ten images in compose.yaml, found: $images" >&2; exit 1; }
# A name without a tag means :latest; alone, docker save would take every tag of it.
images=$(echo "$images" | sed 's/^[^:]*$/&:latest/')
for image in $images; do
  docker image inspect "$image" >/dev/null 2>&1 || { echo "missing image: $image (build it first)" >&2; exit 1; }
done
[ -z "$(git status --porcelain -- $FILES)" ] || echo "note: uncommitted changes here are not sent" >&2

# there <image>: its ID on the server, empty if it isn't there
there() { ssh "$host" "docker image inspect -f '{{.Id}}' '$1' 2>/dev/null || true"; }
send=
for image in $images; do
  [ "$(docker image inspect -f '{{.Id}}' "$image")" = "$(there "$image")" ] || send="$send $image"
done
if [ -n "$send" ]; then
  echo "sending images:$send"
  docker save $send | gzip | ssh "$host" 'gunzip | docker load'
  for image in $send; do
    [ "$(docker image inspect -f '{{.Id}}' "$image")" = "$(there "$image")" ] || { echo "not received: $image" >&2; exit 1; }
  done
else
  echo "images: already there"
fi

# Keep the server tight: of the webmail's images, only the two newest, the one just sent and any
# in use stay (the one before is there to go back to); untagged leftovers go. Never fails a send.
ssh "$host" "sh -s -- $(echo $images)" <<'PRUNE' || echo "note: old images not removed" >&2
all=$(docker images --format '{{.Repository}}:{{.Tag}}' konbi-bulwark | grep -v '<none>' | sort -V)
keep=$( { printf '%s\n' "$@"; echo "$all" | tail -n 2; docker ps -a --format '{{.Image}}'; } )
for image in $all; do
  echo "$keep" | grep -qxF "$image" || { docker rmi "$image" >/dev/null && echo "removed old image $image"; }
done
docker image prune -f >/dev/null
PRUNE

echo "sending the configuration ($(git rev-parse --short HEAD)) and the plugins"
# These folders hold nothing of the server's own: emptied, so that removed files go too.
ssh "$host" 'mkdir -p konbi/stack/plugins konbi/stack/extra && cd konbi/stack && rm -rf authelia caddy edentext icons meet switch scripts signin stalwart plugins/*.zip'
git archive HEAD -- $FILES | ssh "$host" 'tar -x -C konbi/stack'
scp -q $plugins "$host:konbi/stack/plugins/"
echo "sent. On the server: cd konbi/stack && ./scripts/up.sh"
