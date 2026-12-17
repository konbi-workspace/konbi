#!/bin/sh
# forge.konbi.cc's backup: a nightly copy in /srv/backup/data that the backup server FETCHES (SFTP, read only).
# Installed as /usr/local/sbin/konbi-forge-backup by prepare.sh; run as root.
#   data/forgejo/        /opt/forgejo/data: repositories, packages, attachments, configuration, secrets
#   data/forgejo-db/     Forgejo's database (SQLite's backup)
#   data/deploy/         compose files and Caddyfile
#   data/www, docs, ...  the sites Caddy serves beside the forge (konbi.cc, docs, quixote) and their helpers
#   data/monitoring/     Beszel and Gatus (databases by SQLite's backup) and their configuration; not the logs
#   data/system/         konbi's systemd units and commands, sshd's drop-ins
#   STATUS               "ok <date>" or why it failed
# Left out: logs, indexes, queues, temporary files and TLS certificates (asked for again).
set -eu
SRC=${SRC:-/opt/forgejo}
OUT=/srv/backup
D=$OUT/data
U=konbi-backup
exec 9>/run/konbi-forge-backup.lock
flock -n 9 || { echo "another backup is running" >&2; exit 1; }
fail() { echo "failed: $*" > "$OUT/STATUS"; echo "failed: $*" >&2; exit 1; }
echo "running since $(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$OUT/STATUS"
mkdir -p "$D/forgejo" "$D/forgejo-db" "$D/deploy"

sqlite() { # <source> <destination>
  python3 -I - "$1" "$2.tmp" <<'PY' || fail "sqlite backup $1"
import sqlite3, sys
src = sqlite3.connect(sys.argv[1], timeout=60)
dst = sqlite3.connect(sys.argv[2])
with dst:
    src.backup(dst)
assert dst.execute("pragma quick_check").fetchone()[0] == "ok"
src.close(); dst.close()
PY
  mv "$2.tmp" "$2"
}
copy() { rsync -a --delete --delete-excluded "$@" || fail "rsync $*"; }

# The database first: the repositories copied after it hold at least what it names.
sqlite "$SRC/data/gitea/gitea.db" "$D/forgejo-db/gitea.db"
copy --exclude='/gitea/gitea.db*' --exclude=/gitea/log/ --exclude=/gitea/indexers/ \
  --exclude=/gitea/queues/ --exclude=/gitea/tmp/ --exclude=/gitea/repo-archive/ \
  "$SRC/data/" "$D/forgejo/"
copy "$SRC/compose.yaml" "$SRC/Caddyfile" "$D/deploy/"
[ ! -f "$SRC/compose.override.yaml" ] || copy "$SRC/compose.override.yaml" "$D/deploy/"
for p in /srv/www /srv/docs /srv/quixote /opt/quixote-relay /opt/konbi-watch; do
  [ ! -d "$p" ] || copy "$p/" "$D/${p##*/}/"
done
M=/opt/monitoring
if [ -d "$M" ]; then
  copy --exclude='*.db' --exclude='*.db-shm' --exclude='*.db-wal' --exclude=/victorialogs/ --exclude=/beszel/socket/ "$M/" "$D/monitoring/"
  for db in beszel/data/data.db beszel/data/auxiliary.db gatus/data/gatus.db; do
    [ ! -f "$M/$db" ] || sqlite "$M/$db" "$D/monitoring/$db"
  done
fi
mkdir -p "$D/system/systemd" "$D/system/bin" "$D/system/sshd_config.d"
copy --include='konbi-*.service' --include='konbi-*.timer' --exclude='*' /etc/systemd/system/ "$D/system/systemd/"
copy --include='konbi-*' --exclude='*' /usr/local/bin/ "$D/system/bin/"
copy /etc/ssh/sshd_config.d/ "$D/system/sshd_config.d/"
# A repository copied while it was written to fails here; copied again, once.
check_repos() {
  for r in "$D"/forgejo/git/repositories/*/*.git; do
    [ -d "$r" ] || continue
    git -c safe.directory='*' --git-dir="$r" fsck --connectivity-only --no-dangling >/dev/null 2>&1 || { echo "$r"; return 1; }
  done
}
if ! check_repos; then
  sqlite "$SRC/data/gitea/gitea.db" "$D/forgejo-db/gitea.db"
  copy "$SRC/data/git/" "$D/forgejo/git/"
  bad=$(check_repos) || fail "a repository's copy is broken: $bad"
fi

chown -R "$U:$U" "$D"
chmod -R u+rX,go-rwx "$D"
echo "ok $(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$OUT/STATUS"
chmod 644 "$OUT/STATUS"
echo "backup ready: $(du -sh "$D" | cut -f1)"
