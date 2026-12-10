#!/bin/sh
# Once, on the server, as root (sudo): let a backup server FETCH the stack's data, without the
# preparation using the server's disk (see scripts/backup.sh for what is where).
#   - a user, konbi-backup: no shell, SFTP only, read only, locked in /srv/backup,
#     public key only (the key you give; add from="<its address>" to it when you know it)
#   - in /srv/backup: a tmpfs (memory) ram/, the Photos and Drive volumes bind mounted read only
#     under files/, and stalwart/ (hard links); all in /etc/fstab, so they come back after a reboot
#   - scripts/backup.sh every night at 03:00 (systemd timer); nothing is stopped
# Usage: sudo scripts/prepare-backup.sh "<public key line of the backup server>"
# Safe to re-run (the key is replaced).
set -eu
[ "$(id -u)" = 0 ] || { echo "run as root (sudo)" >&2; exit 1; }
[ $# = 1 ] || { echo "usage: $0 \"<public key>\"" >&2; exit 2; }
key=$1
case $key in ssh-ed25519\ *|ssh-rsa\ *|ecdsa-sha2-*|from=*) ;; *) echo "not a public key line" >&2; exit 2;; esac
stack=$(cd "$(dirname "$0")/.." && pwd)
user=konbi-backup
project=${COMPOSE_PROJECT_NAME:-konbi}
command -v rsync >/dev/null || apt-get install -y rsync

id "$user" >/dev/null 2>&1 || useradd --system --home-dir /srv/backup --shell /usr/sbin/nologin "$user"
# A chroot's root must belong to root and not be writable by anyone else.
install -d -o root -g root -m 755 /srv/backup /srv/backup/ram /srv/backup/files /srv/backup/files/immich-data \
  /srv/backup/files/sftpgo-data /srv/backup/stalwart
printf '%s\n' "$key" > /etc/ssh/authorized_keys.konbi-backup
chmod 644 /etc/ssh/authorized_keys.konbi-backup

# Mounts, in /etc/fstab (a block of our own, replaced on each run).
sed -i '/^# konbi-backup begin/,/^# konbi-backup end/d' /etc/fstab
cat >> /etc/fstab <<EOF
# konbi-backup begin
tmpfs /srv/backup/ram tmpfs size=512m,mode=0755,nodev,nosuid,noexec,nofail,x-systemd.before=docker.service 0 0
/var/lib/docker/volumes/${project}_immich-data/_data /srv/backup/files/immich-data none bind,ro,nofail 0 0
/var/lib/docker/volumes/${project}_sftpgo-data/_data /srv/backup/files/sftpgo-data none bind,ro,nofail 0 0
# konbi-backup end
EOF
systemctl daemon-reload
for m in ram files/immich-data files/sftpgo-data; do
  mountpoint -q "/srv/backup/$m" || mount "/srv/backup/$m"
done
# Mounted read only? (a bind mount made with "bind,ro" must come out ro)
for m in files/immich-data files/sftpgo-data; do
  findmnt -no OPTIONS "/srv/backup/$m" | grep -qw ro || { mount -o remount,bind,ro "/srv/backup/$m"; }
  findmnt -no OPTIONS "/srv/backup/$m" | grep -qw ro || { echo "not read only: /srv/backup/$m" >&2; exit 1; }
done

cat > /etc/ssh/sshd_config.d/konbi-backup.conf <<EOF
Match User $user
	ChrootDirectory /srv/backup
	ForceCommand internal-sftp -R
	AuthorizedKeysFile /etc/ssh/authorized_keys.konbi-backup
	AuthenticationMethods publickey
	PasswordAuthentication no
	AllowTcpForwarding no
	X11Forwarding no
	PermitTTY no
EOF
sshd -t
systemctl reload ssh

cat > /etc/systemd/system/konbi-backup.service <<EOF
[Unit]
Description=Prepare the stack's backup in /srv/backup (fetched by the backup server)
[Service]
Type=oneshot
Environment=STACK=$stack
ExecStart=/bin/sh $stack/scripts/backup.sh
Nice=10
IOSchedulingClass=idle
EOF
cat > /etc/systemd/system/konbi-backup.timer <<'EOF'
[Unit]
Description=Nightly backup preparation
[Timer]
OnCalendar=*-*-* 03:00:00
RandomizedDelaySec=300
Persistent=true
[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now konbi-backup.timer
echo "ready: first run with 'sudo systemctl start konbi-backup'"
