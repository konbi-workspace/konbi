#!/bin/sh
# Take from the public forge what release.lock names: the plugins' zips (into plugins/) and
# konbi's images, each checked against its SHA-256 or digest; and what upstream.lock pins. The way to install or update a
# server without the build server; send.sh is the other way. Then: scripts/up.sh.
# Usage: scripts/fetch.sh        (in the stack's folder, ~/konbi/stack)
set -eu
cd "$(dirname "$0")/.."
FORGE=${FORGE:-forge.konbi.cc}
OWNER=${FORGE_OWNER:-konbi}
[ -f release.lock ] || { echo "no release.lock here" >&2; exit 1; }
mkdir -p plugins

keep=
while read -r kind name version sum; do
  [ "$kind" = plugin ] || continue
  zip=plugins/$name.zip
  keep="$keep $name.zip"
  if [ -f "$zip" ] && [ "$(sha256sum "$zip" | cut -d' ' -f1)" = "$sum" ]; then
    echo "plugin $name $version: already here"; continue
  fi
  curl -fsSL -o "$zip.part" "https://$FORGE/api/packages/$OWNER/generic/$name/$version/$name.zip"
  [ "$(sha256sum "$zip.part" | cut -d' ' -f1)" = "$sum" ] || { rm -f "$zip.part"; echo "plugin $name: wrong checksum" >&2; exit 1; }
  mv "$zip.part" "$zip"
  echo "plugin $name $version: fetched"
done < release.lock
# Plugins the lock no longer names go, as with send.sh.
for zip in plugins/*.zip; do
  [ -e "$zip" ] || continue
  case " $keep " in *" ${zip#plugins/} "*) ;; *) rm -f "$zip"; echo "removed $zip" ;; esac
done

while read -r kind image digest; do
  [ "$kind" = image ] || continue
  remote=$FORGE/$OWNER/${image%%:*}@$digest
  if [ "$(docker image inspect -f '{{join .RepoDigests " "}}' "$image" 2>/dev/null | grep -c "$digest")" -gt 0 ]; then
    echo "image $image: already here"; continue
  fi
  docker pull -q "$remote" >/dev/null
  docker tag "$remote" "$image"
  echo "image $image: fetched"
done < release.lock

# Every image of konbi's that compose.yaml names must now be here (else it was not published); those of
# services under a `profiles:` (set aside) are not published.
for image in $(awk '/^  [A-Za-z0-9_-]+:[ ]*$/ {if(img!="" && !prof) print img; img=""; prof=0; next} /^[^ ]/ {if(img!="" && !prof) print img; img=""; prof=0} /^    profiles:/ {prof=1} /^    image:/ {img=$2} END{if(img!="" && !prof) print img}' compose.yaml | sed -n -e 's/^\(konbi-[^ ]*\).*/\1/p' -e 's/^\${BULWARK_IMAGE:-\([^}]*\)}.*/\1/p' | sort -u | sed 's/^[^:]*$/&:latest/'); do
  docker image inspect "$image" >/dev/null 2>&1 || { echo "compose.yaml names $image, which release.lock does not: not published yet" >&2; exit 1; }
done
# The other projects' images, at the digest upstream.lock pins: from the forge's copy, else from their
# publisher. A version the lock does not know yet is left to Docker, which takes it by its tag.
if [ -f upstream.lock ] && [ "$(uname -m)" = x86_64 ]; then
  named=$(sed -E 's/\$\{[A-Z_]+:-([^}]*)\}/\1/g' compose.yaml scripts/*.sh)
  while read -r image pinned id; do
    case $image in ''|'#'*) continue ;; *@*) continue ;; esac   # @: compose.yaml pins it itself
    printf '%s\n' "$named" | grep -qF -- "$image" || continue
    case $(docker image inspect -f '{{.Id}}' "$image" 2>/dev/null || true) in
      "$id"|"${pinned#*@}") echo "image $image: already here"; continue ;;
    esac
    for remote in "$FORGE/$OWNER/upstream/$pinned" "$pinned"; do
      if docker pull -q "$remote" </dev/null >/dev/null; then
        docker tag "$remote" "$image"
        echo "image $image: fetched from ${remote%%/*}"
        continue 2
      fi
    done
    echo "warning: image $image: its pinned version is neither on $FORGE nor at its publisher; Docker will try the tag" >&2
  done < upstream.lock
fi
echo "fetched. Then: ./scripts/up.sh"
