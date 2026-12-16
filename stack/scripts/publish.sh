#!/bin/sh
# Publish on the public forge what a server installs, so that it can be installed from there:
# konbi's images (the forge's container registry) and the plugins' zips (generic packages).
# Then writes release.lock: each plugin's version and SHA-256, each image's digest. Commit it:
# scripts/fetch.sh, on a server, takes exactly what it says.
# Runs on the build server, after the images and zips are built (the same ones send.sh sends).
# Usage: scripts/publish.sh           Token: FORGE_TOKEN, or token= in ~/.config/konbi/forge-credentials
set -eu
cd "$(dirname "$0")/.."
FORGE=${FORGE:-forge.konbi.cc}
OWNER=${FORGE_OWNER:-konbi}
USER_=${FORGE_USER:-claude}
TOKEN=${FORGE_TOKEN:-$(sed -n 's/^token=//p' "${KONBI_CREDENTIALS:-$HOME/.config/konbi/forge-credentials}" 2>/dev/null)}
[ -n "$TOKEN" ] || { echo "no token: set FORGE_TOKEN" >&2; exit 1; }

# The plugins: the ones send.sh sends. The images: konbi's own, in compose.yaml as committed, but not those of
# services under a `profiles:` (none today; kept so a set-aside service never ships).
plugins=$(sed -n 's/^for name in \(bulwark-[^;]*\); do$/\1/p' scripts/send.sh)
[ "$(echo $plugins | wc -w)" -ge 10 ] || { echo "could not read the plugins from send.sh" >&2; exit 1; }
images=$(git show HEAD:./compose.yaml | awk '/^  [A-Za-z0-9_-]+:[ ]*$/ {if(img!="" && !prof) print img; img=""; prof=0; next} /^[^ ]/ {if(img!="" && !prof) print img; img=""; prof=0} /^    profiles:/ {prof=1} /^    image:/ {img=$2} END{if(img!="" && !prof) print img}' | sed -n -e 's/^\(konbi-[^ ]*\).*/\1/p' -e 's/^\${BULWARK_IMAGE:-\([^}]*\)}.*/\1/p' | sort -u | sed 's/^[^:]*$/&:latest/')

# konbi-dns (dns/, run by scripts/dns.sh) is published by the CI alone (tag dns-vX.Y.Z), which also proposes its
# line of release.lock: kept as it is here, never pushed from this machine.
dns_line=$(grep "^image $(sed -n 's/^IMAGE=//p' scripts/dns.sh) sha256:" release.lock) || {
  echo "release.lock has no line for the konbi-dns that dns.sh runs: merge the CI's pull request first" >&2; exit 1; }

lock=$(mktemp)
trap 'rm -f "$lock"' EXIT
{
  echo "# What scripts/fetch.sh takes from $FORGE. Written by scripts/publish.sh: do not edit."
  echo "# plugin <name> <version> <sha256 of the zip>"
  echo "# image <name:tag> <digest on $FORGE/$OWNER>"
} > "$lock"

PLUGINS_DIR=${KONBI_PLUGINS:-../../konbi-bulwark/plugins}   # konbi-bulwark, next to infra
for name in $plugins; do
  zip=$PLUGINS_DIR/$name/$name.zip
  [ -f "$zip" ] || { echo "missing: $zip (npm run package there)" >&2; exit 1; }
  version=$(unzip -p "$zip" manifest.json | python3 -I -c 'import json,sys; print(json.load(sys.stdin)["version"])')
  sum=$(sha256sum "$zip" | cut -d' ' -f1)
  url="https://$FORGE/api/packages/$OWNER/generic/$name/$version/$name.zip"
  code=$(curl -s -o /dev/null -w '%{http_code}' --user "$USER_:$TOKEN" --upload-file "$zip" "$url")
  case $code in
    201) echo "plugin $name $version: published" ;;
    409) there=$(curl -fsSL "$url" | sha256sum | cut -d' ' -f1)
         [ "$there" = "$sum" ] || { echo "plugin $name $version is on $FORGE with other content: raise its version" >&2; exit 1; }
         echo "plugin $name $version: already there" ;;
    *) echo "plugin $name: upload failed ($code)" >&2; exit 1 ;;
  esac
  echo "plugin $name $version $sum" >> "$lock"
done

echo "$TOKEN" | docker login "$FORGE" -u "$USER_" --password-stdin >/dev/null
for image in $images; do
  docker image inspect "$image" >/dev/null 2>&1 || { echo "missing image: $image (build it first)" >&2; exit 1; }
  remote=$FORGE/$OWNER/$image
  docker tag "$image" "$remote"
  digest=$(docker push "$remote" | sed -n 's/.*digest: \(sha256:[0-9a-f]*\).*/\1/p')
  docker rmi "$remote" >/dev/null
  [ -n "$digest" ] || { echo "image $image: push failed" >&2; exit 1; }
  echo "image $image: $digest"
  echo "image $image $digest" >> "$lock"
done

echo "$dns_line" >> "$lock"
cp "$lock" release.lock
echo "release.lock written: commit it, then servers take it with scripts/fetch.sh"
