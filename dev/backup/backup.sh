#!/bin/sh
# Forgejo's backup (the build server): a nightly copy in /srv/backup/data that a backup server
# FETCHES (SFTP, read only). Installed as /usr/local/sbin/konbi-dev-backup by prepare.sh; run as root.
#   data/forgejo/        ~/forgejo: repositories, packages, attachments, configuration
#   data/forgejo-db/     Forgejo's database (SQLite's backup)
#   STATUS               "ok <date>" or why it failed
# Only Forgejo. Left out: the CI's Docker data, logs and indexes.
set -eu
H=${H:-/home/user}
OUT=/srv/backup
D=$OUT/data
U=konbi-backup
exec 9>/run/konbi-dev-backup.lock
flock -n 9 || { echo "another backup is running" >&2; exit 1; }
fail() { echo "failed: $*" > "$OUT/STATUS"; echo "failed: $*" >&2; exit 1; }
echo "running since $(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$OUT/STATUS"
mkdir -p "$D/forgejo"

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
mkdir -p "$D/forgejo-db"
sqlite "$H/forgejo/data/gitea/gitea.db" "$D/forgejo-db/gitea.db"
copy --exclude='/data/gitea/gitea.db*' --exclude=/data/gitea/log/ --exclude=/data/gitea/indexers/ \
  --exclude=/data/gitea/queues/ --exclude=/data/gitea/tmp/ --exclude=/data/gitea/repo-archive/ \
  --exclude=/runner/docker/ "$H/forgejo/" "$D/forgejo/"
# A repository copied while it was written to fails here; copied again, once.
check_repos() {
  for r in "$D"/forgejo/data/git/repositories/*/*.git; do
    git -c safe.directory='*' --git-dir="$r" fsck --connectivity-only --no-dangling >/dev/null 2>&1 || { echo "$r"; return 1; }
  done
}
if ! check_repos; then
  sqlite "$H/forgejo/data/gitea/gitea.db" "$D/forgejo-db/gitea.db"
  copy "$H/forgejo/data/git/" "$D/forgejo/data/git/"
  bad=$(check_repos) || fail "a repository's copy is broken: $bad"
fi

# Everything is the backup user's to read, nobody else's.
chown -R "$U:$U" "$D"
chmod -R u+rX,go-rwx "$D"
echo "ok $(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$OUT/STATUS"
chmod 644 "$OUT/STATUS"
echo "backup ready: $(du -sh "$D" | cut -f1)"
