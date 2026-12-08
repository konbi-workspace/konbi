#!/bin/sh
# forge.konbi.cc's backup: a nightly copy in /srv/backup/data that the backup server FETCHES (SFTP, read only).
# Installed as /usr/local/sbin/konbi-forge-backup by prepare.sh; run as root.
#   data/forgejo/        /opt/forgejo/data: repositories, packages, attachments, configuration, secrets
#   data/forgejo-db/     Forgejo's database (SQLite's backup)
#   data/deploy/         compose.yaml and Caddyfile
#   STATUS               "ok <date>" or why it failed
# Left out: logs, indexes, queues and temporary files.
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
