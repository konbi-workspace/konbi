#!/bin/sh
# Prepare what a backup server comes to fetch (it pulls; this stack pushes nothing): a consistent
# copy of everything under /srv/backup, as plain files, so that restic (Zerobyte) keeps only
# what changed from one night to the next. Nothing is stopped.
#   db/immich.sql      PostgreSQL dump (plain SQL, not compressed: restic deduplicates it)
#   volumes/<name>/    each volume's files; SQLite databases through SQLite's own backup
#   stack/             this folder as deployed: compose, Caddyfile, stalwart/, .env, secrets
#   STATUS             "ok <date>" or the reason it failed (a stale date means no backup)
# Run as root by the timer (prepare-backup.sh installs it). Restore: the wiki's "Backup".
set -eu
STACK=${STACK:-/home/user/konbi/stack}
OUT=${OUT:-/srv/backup}
USER_=${BACKUP_USER:-konbi-backup}
PROJECT=${COMPOSE_PROJECT_NAME:-konbi}
VOL=/var/lib/docker/volumes
STALWART_IMAGE=$(sed -n 's/^ *image: *\(stalwartlabs\/stalwart:[^ ]*\).*/\1/p' "$STACK/compose.yaml" | head -1)
# Plain copies. immich-db is dumped, not copied; Immich's own nightly dumps are left out (ours is there).
VOLUMES="admin-state authelia-data bulwark-data caddy-config caddy-data hooks-state immich-data lldap-data sftpgo-data sftpgo-home stalwart-data"

exec 9>"$OUT/.lock"
flock -n 9 || { echo "another backup is running" >&2; exit 1; }
fail() { echo "failed: $*" > "$OUT/STATUS"; echo "failed: $*" >&2; exit 1; }
mkdir -p "$OUT/db" "$OUT/volumes" "$OUT/stack"

# PostgreSQL (Immich): the whole cluster, restorable into an empty one.
docker exec "${PROJECT}-immich-db-1" pg_dumpall --clean --if-exists --username=immich > "$OUT/db/immich.sql.tmp" \
  || fail "pg_dumpall"
mv "$OUT/db/immich.sql.tmp" "$OUT/db/immich.sql"

# Files. SQLite databases are skipped here and saved below with SQLite's backup (a copy of a
# database in use can be torn). Stalwart's RocksDB is copied live, then checked.
for v in $VOLUMES; do
  [ -d "$VOL/${PROJECT}_$v/_data" ] || fail "no volume ${PROJECT}_$v"
  extra=
  case $v in
    immich-data) extra="--exclude=/backups";;
    # The three SQLite databases are saved below; only those files are left out here.
    authelia-data) extra="--exclude=/db.sqlite3*";;
    lldap-data) extra="--exclude=/users.db*";;
    sftpgo-home) extra="--exclude=/sftpgo.db*";;
  esac
  # shellcheck disable=SC2086
  rsync -a --delete $extra "$VOL/${PROJECT}_$v/_data/" "$OUT/volumes/$v/" || fail "rsync $v"
done
for db in authelia-data/db.sqlite3 lldap-data/users.db sftpgo-home/sftpgo.db; do
  src="$VOL/${PROJECT}_${db%%/*}/_data/${db#*/}"
  [ -f "$src" ] || fail "no database $db"
  python3 -I - "$src" "$OUT/volumes/$db.tmp" <<'PY' || fail "sqlite backup $db"
import sqlite3, sys
src = sqlite3.connect(sys.argv[1], timeout=30)
dst = sqlite3.connect(sys.argv[2])
with dst:
    src.backup(dst)
assert dst.execute("pragma integrity_check").fetchone()[0] == "ok"
src.close(); dst.close()
PY
  mv "$OUT/volumes/$db.tmp" "$OUT/volumes/$db"
done

# Stalwart: the copy above was taken while it ran. Open a scratch copy of it and export every
# object (what a restore does first); if that fails, the copy was torn: copy again, once.
check_stalwart() {
  scratch=$(mktemp -d)
  trap 'rm -rf "$scratch"' EXIT
  cp -a "$OUT/volumes/stalwart-data" "$scratch/data"
  mkdir "$scratch/export"
  # The server runs as an unprivileged user in its container: let it write in the scratch copy.
  chmod 755 "$scratch"; chmod -R a+rwX "$scratch/data" "$scratch/export"
  log=$(docker run --rm --network none -v "$scratch/data:/var/lib/stalwart" -v "$scratch/export:/export" \
    -v "$STACK/stalwart/config.json:/etc/stalwart/config.json:ro" \
    --entrypoint /usr/local/bin/stalwart "$STALWART_IMAGE" -c /etc/stalwart/config.json -e /export 2>&1) || rc=1
  case $log in *Failed*|*rror*) rc=1;; esac
  [ -n "$(find "$scratch/export" -type f -size +0 | head -1)" ] || rc=1
  [ "${rc:-0}" = 0 ] || echo "$log" | tail -5 >&2
  rm -rf "$scratch"; trap - EXIT
  return "${rc:-0}"
}
if ! check_stalwart; then
  rsync -a --delete "$VOL/${PROJECT}_stalwart-data/_data/" "$OUT/volumes/stalwart-data/" || fail "rsync stalwart-data (2nd)"
  check_stalwart || fail "the copy of Stalwart's store does not open"
fi

# The stack as deployed (secrets included: the backup server keeps them encrypted).
rsync -a --delete "$STACK/" "$OUT/stack/" || fail "rsync stack"

chown -R "$USER_:$USER_" "$OUT/db" "$OUT/volumes" "$OUT/stack"
chmod -R u+rX,g+rX,o-rwx "$OUT/db" "$OUT/volumes" "$OUT/stack"
echo "ok $(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$OUT/STATUS"
echo "backup ready in $OUT ($(du -sh "$OUT" | cut -f1))"
