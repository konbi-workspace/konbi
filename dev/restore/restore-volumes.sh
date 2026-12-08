#!/bin/sh
# Copy a pulled export into the named volumes of project konbi-restore (ownership as on the server).
set -eu
P=$HOME/konbi/restore-test/pull
put() {  # volume source owner
  docker volume create konbi-restore_$1 >/dev/null
  docker run --rm -v konbi-restore_$1:/to -v "$2":/from:ro alpine sh -c "cp -a /from/. /to/ && chown -R $3 /to && chown $4 /to" 
}
put stalwart-data  $P/stalwart             2000:2000 2000:2000
put immich-data    $P/files/immich-data    0:0       0:0
put sftpgo-data    $P/files/sftpgo-data    1000:1000 1000:1000
put sftpgo-home    $P/ram/volumes/sftpgo-home 1000:1000 1000:1000
put authelia-data  $P/ram/volumes/authelia-data 0:0 0:0
put lldap-data     $P/ram/volumes/lldap-data 1000:1000 1000:1000
put hooks-state    $P/ram/volumes/hooks-state 65534:65534 65534:0
put admin-state    $P/ram/volumes/admin-state 65534:65534 65534:0
put bulwark-data   $P/ram/volumes/bulwark-data 1001:65533 1001:0
put caddy-data     $P/ram/volumes/caddy-data 0:0 0:0
put caddy-config   $P/ram/volumes/caddy-config 0:0 0:0
put syncthing-config $P/ram/volumes/syncthing-config 1000:1000 1000:1000
echo volumes restored
