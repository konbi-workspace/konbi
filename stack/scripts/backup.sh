#!/bin/sh
# Prepare what a backup server comes to fetch (it pulls; this stack pushes nothing), WITHOUT using
# the server's disk: what is big is shown where it is, what must be made goes to memory.
# Everything is under /srv/backup (the backup user's SFTP root, read only):
#   files/immich-data, files/sftpgo-data   the volumes themselves, bind mounted read only (no copy;
#                                          the photos and the files of Drive: what grows)
#   stalwart/          Stalwart's store: its immutable files (.sst, .blob) are hard links to the live
#                      ones (no copy, no space); the few that change are copied (a few hundred KB)
#   ram/               a tmpfs (memory): db/immich.sql, the volumes that are small or hold secrets,
#                      SQLite databases saved with SQLite's backup, stack/ (compose, .env, secrets),
#                      STATUS ("ok <date>" or why it failed; a stale date means no backup)
# Run as root by the timer (prepare-backup.sh installs it). Nothing is stopped.
set -eu
STACK=${STACK:-$(cd "$(dirname "$0")/.." && pwd)}
OUT=${OUT:-/srv/backup}
USER_=${BACKUP_USER:-konbi-backup}
PROJECT=${COMPOSE_PROJECT_NAME:-konbi}
VOL=/var/lib/docker/volumes
SRC=$VOL/${PROJECT}_stalwart-data/_data
SCRATCH=${SCRATCH:-/var/lib/konbi-backup-scratch}   # on the volumes' disk (hard links), emptied after use
STALWART_IMAGE=$(sed -n 's/^ *image: *\(stalwartlabs\/stalwart:[^ ]*\).*/\1/p' "$STACK/compose.yaml" | head -1)
RAM=$OUT/ram
# Small, or with secrets in them: copied to memory (not shown in place).
SMALL="admin-state authelia-data bulwark-data caddy-config caddy-data hooks-state lldap-data sftpgo-home syncthing-config vaultwarden-data vault-service-state vpn-data vpn-service-state vpn-adguard-conf backup-zerobyte-data backup-service-state news-state chat-service-state memos-data booking-service-state import-service-state"
# Volumes that are NOT in SMALL, and why (tests/test_backup_coverage.py: a new volume must be in one of the two).
#   saved another way: immich-data sftpgo-data stalwart-data immich-db news-db chat-nats-data
#   nothing to keep:   backup-people backup-wake chat-operator chat-search vpn-adguard-work
#   nothing to keep:   meet-wake meet-web-config meet-web-storage meet-prosody-config meet-prosody-plugins
#   nothing to keep:   meet-prosody-data meet-jicofo-config meet-jvb-config
#   nothing to keep:   ml-wake immich-ml-cache
# Folders of the server's own to add to the export, if they exist: the monitoring agent, and anything an
# administrator puts in EXTRA_DIR (data of an app since removed, for instance).
EXTRA_DIR=${EXTRA_DIR:-/var/lib/konbi-backup-extra}

mountpoint -q "$RAM" || { echo "$RAM is not a tmpfs mount: run prepare-backup.sh" >&2; exit 1; }
exec 9>"$RAM/.lock"
flock -n 9 || { echo "another backup is running" >&2; exit 1; }
fail() { echo "failed: $*" > "$RAM/STATUS"; echo "failed: $*" >&2; rm -rf "$SCRATCH"; exit 1; }
for v in immich-data sftpgo-data; do
  mountpoint -q "$OUT/files/$v" || fail "$OUT/files/$v is not mounted: run prepare-backup.sh"
done
mkdir -p "$RAM/db" "$RAM/volumes" "$RAM/stack" "$OUT/stalwart"

# PostgreSQL (Immich): the whole cluster, restorable into an empty one. To memory.
docker exec "${PROJECT}-immich-db-1" pg_dumpall --clean --if-exists --username=immich > "$RAM/db/immich.sql.tmp" \
  || fail "pg_dumpall (or memory full)"
mv "$RAM/db/immich.sql.tmp" "$RAM/db/immich.sql"

# PostgreSQL (News: Miniflux, each person's sources and the last two weeks of articles). To memory.
if docker inspect "${PROJECT}-news-db-1" >/dev/null 2>&1; then
  docker exec "${PROJECT}-news-db-1" pg_dumpall --clean --if-exists --username=miniflux > "$RAM/db/news.sql.tmp" \
    || fail "pg_dumpall of news (or memory full)"
  mv "$RAM/db/news.sql.tmp" "$RAM/db/news.sql"
fi


# Chat (TALK): messages, files, accounts and message keys, by Chatto's own backup, encrypted with
# CHAT_BACKUP_PASSPHRASE (.env, also in ram/stack: keep a copy of it elsewhere). To memory.
if docker inspect "${PROJECT}-chatto-1" >/dev/null 2>&1; then
  rm -rf "$RAM/db/chat"; mkdir -p "$RAM/db/chat"
  chown 65534:65534 "$RAM/db/chat"                      # Chatto's user
  sed -n 's/^CHAT_BACKUP_PASSPHRASE=//p' "$STACK/.env" |
    (cd "$STACK" && docker compose run --rm --no-deps -T -v "$RAM/db/chat:/backup" chatto \
       backup --include-keys --encrypt --passphrase-stdin --output /backup/chat.tar.gz.age) >/dev/null 2>"$RAM/db/chat.log" \
    || fail "chatto backup (or memory full): $(tail -n 1 "$RAM/db/chat.log")"
  rm -f "$RAM/db/chat.log"
  chown -R "$(id -u):$(id -g)" "$RAM/db/chat"
fi

# The small volumes. SQLite databases are saved below with SQLite's backup (a copy of a database in
# use can be torn).
for v in $SMALL; do
  if [ ! -d "$VOL/${PROJECT}_$v/_data" ]; then
    case $v in syncthing-config|vaultwarden-data|vault-service-state|vpn-data|vpn-service-state|vpn-adguard-conf|backup-zerobyte-data|backup-service-state|news-state|chat-service-state|memos-data|booking-service-state|import-service-state) continue;; esac   # a server not yet updated to Sync, Vault, VPN, Backups, News or TALK has none
    fail "no volume ${PROJECT}_$v"
  fi
  extra=
  case $v in
    authelia-data) extra="--exclude=/db.sqlite3*";;
    lldap-data) extra="--exclude=/users.db*";;
    sftpgo-home) extra="--exclude=/sftpgo.db*";;
    vpn-data) extra="--exclude=/sqlite.db*";;                  # the VPN's devices, saved below
    hooks-state) extra="--exclude=/tags.db*";;                 # Drive's tags, saved below
    vaultwarden-data) extra="--exclude=/db.sqlite3*";;          # the vaults (ciphertext), saved below; attachments and keys are copied
    backup-zerobyte-data) extra="--exclude=/data/*.db* --exclude=/restic";;   # its settings are saved below; caches are not kept
    memos-data) extra="--exclude=/memos_prod.db*";;           # the memos, saved below; attached files are copied
    import-service-state) extra="--exclude=/scratch";;       # Gmail imports: which were done; not the mail in transit
    syncthing-config) extra="--exclude=/config/index-v2";;      # Syncthing's index: rebuilt by a rescan; its key, certificate and config.xml are what a restore needs
  esac
  # shellcheck disable=SC2086
  rsync -a --delete $extra "$VOL/${PROJECT}_$v/_data/" "$RAM/volumes/$v/" || fail "rsync $v (or memory full)"
done
VAULT_DB=
[ -f "$VOL/${PROJECT}_vaultwarden-data/_data/db.sqlite3" ] && VAULT_DB=vaultwarden-data/db.sqlite3
VPN_DB=
[ -f "$VOL/${PROJECT}_vpn-data/_data/sqlite.db" ] && VPN_DB=vpn-data/sqlite.db
ZB_DB=
[ -f "$VOL/${PROJECT}_backup-zerobyte-data/_data/data/zerobyte.db" ] && ZB_DB=backup-zerobyte-data/data/zerobyte.db
MEMOS_DB=
[ -f "$VOL/${PROJECT}_memos-data/_data/memos_prod.db" ] && MEMOS_DB=memos-data/memos_prod.db
TAGS_DB=
[ -f "$VOL/${PROJECT}_hooks-state/_data/tags.db" ] && TAGS_DB=hooks-state/tags.db
for db in authelia-data/db.sqlite3 lldap-data/users.db sftpgo-home/sftpgo.db $VAULT_DB $VPN_DB $ZB_DB $MEMOS_DB $TAGS_DB; do
  src="$VOL/${PROJECT}_${db%%/*}/_data/${db#*/}"
  [ -f "$src" ] || fail "no database $db"
  python3 -I - "$src" "$RAM/volumes/$db.tmp" <<'PY' || fail "sqlite backup $db"
import sqlite3, sys
src = sqlite3.connect(sys.argv[1], timeout=30)
dst = sqlite3.connect(sys.argv[2])
with dst:
    src.backup(dst)
assert dst.execute("pragma integrity_check").fetchone()[0] == "ok"
src.close(); dst.close()
PY
  mv "$RAM/volumes/$db.tmp" "$RAM/volumes/$db"
done

# The stack as deployed (secrets included: the backup server keeps them encrypted). Not the plugins'
# zips (built from the repositories).
rsync -a --delete --exclude=/plugins/ "$STACK/" "$RAM/stack/" || fail "rsync stack"

# The server's own folders (see EXTRA_DIR above).
own=
if [ -d "$STACK/../monitoring-agent" ]; then
  rsync -a --delete "$STACK/../monitoring-agent/" "$RAM/monitoring-agent/" || fail "rsync monitoring-agent"
  own="$own $RAM/monitoring-agent"
fi
if [ -d "$EXTRA_DIR" ]; then
  rsync -a --delete "$EXTRA_DIR/" "$RAM/extra/" || fail "rsync $EXTRA_DIR (or memory full)"
  own="$own $RAM/extra"
fi

# Stalwart's store: <from> -> <to>. Immutable files are hard links (a link costs nothing; a file that
# Stalwart removes stays only until the next run); what changes in place (write-ahead log, manifest) is
# copied. The RocksDB info logs (LOG*) are not needed.
snapshot() {
  rsync -a --delete --link-dest="$1" --include='*/' --include='*.sst' --include='*.blob' --exclude='*' "$1/" "$2/" || return 1
  rsync -a --delete --exclude='LOG*' --exclude='*.sst' --exclude='*.blob' "$1/" "$2/" || return 1
}
# Open a copy and export every object (what a restore does first); a torn copy fails here and is taken
# again, once. Opening changes files, so it is done on a copy that links only what is immutable.
check_stalwart() {
  rm -rf "$SCRATCH"; mkdir -p "$SCRATCH/data" "$SCRATCH/export"
  snapshot "$OUT/stalwart" "$SCRATCH/data" || return 1
  chmod 755 "$SCRATCH"; chmod -R a+rwX "$SCRATCH/export"
  find "$SCRATCH/data" -type f ! -name '*.sst' ! -name '*.blob' -exec chmod a+rw {} +
  chmod a+rwx "$SCRATCH/data"
  rc=0
  # (a writable /var/log/stalwart: without it Stalwart 1.3 prints "Failed to create log file", read below as a failure)
  log=$(docker run --rm --network none --tmpfs /var/log/stalwart:mode=1777 -v "$SCRATCH/data:/var/lib/stalwart" -v "$SCRATCH/export:/export" \
    -v "$STACK/stalwart/config.json:/etc/stalwart/config.json:ro" \
    --entrypoint /usr/local/bin/stalwart "$STALWART_IMAGE" -c /etc/stalwart/config.json -e /export 2>&1) || rc=1
  case $log in *Failed*|*rror*) rc=1;; esac
  [ -n "$(find "$SCRATCH/export" -type f -size +0 | head -1)" ] || rc=1
  [ "$rc" = 0 ] || echo "$log" | tail -5 >&2
  rm -rf "$SCRATCH"
  return "$rc"
}
snapshot "$SRC" "$OUT/stalwart" || fail "stalwart snapshot"
if ! check_stalwart; then
  snapshot "$SRC" "$OUT/stalwart" || fail "stalwart snapshot (2nd)"
  check_stalwart || fail "the copy of Stalwart's store does not open"
fi

# What is in memory is the backup user's to read.
chown -R "$USER_:$USER_" "$RAM/db" "$RAM/volumes" "$RAM/stack" $own
chmod -R u+rX,g+rX,o-rwx "$RAM/db" "$RAM/volumes" "$RAM/stack" $own
echo "ok $(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$RAM/STATUS"
chmod 644 "$RAM/STATUS"
echo "backup ready: memory $(du -sh "$RAM" | cut -f1); Stalwart's copy on disk: $(du -sh "$OUT/stalwart" | cut -f1) (links count once)"
