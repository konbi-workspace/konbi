#!/bin/sh
# Once, on forge.konbi.cc, as root: the user konbi-backup (SFTP only, read only, locked in
# /srv/backup, public key only), and backup.sh every night at 02:50.
# Usage: sudo forge/backup/prepare.sh "<public key line of the backup server>"
# Safe to re-run (the script and the key are replaced).
set -eu
[ "$(id -u)" = 0 ] || { echo "run as root (sudo)" >&2; exit 1; }
[ $# = 1 ] || { echo "usage: $0 \"<public key>\"" >&2; exit 2; }
case $1 in ssh-ed25519\ *|ssh-rsa\ *|ecdsa-sha2-*|from=*) ;; *) echo "not a public key line" >&2; exit 2;; esac
user=konbi-backup
command -v rsync >/dev/null 2>&1 || apt-get install -y rsync >/dev/null
id "$user" >/dev/null 2>&1 || useradd --system --home-dir /srv/backup --shell /usr/sbin/nologin "$user"
install -d -o root -g root -m 755 /srv/backup
install -d -o root -g root -m 755 /srv/backup/data
printf '%s\n' "$1" > /etc/ssh/authorized_keys.konbi-backup
chmod 644 /etc/ssh/authorized_keys.konbi-backup
# A copy: root does not run a file that an ordinary user can change.
install -o root -g root -m 755 "$(dirname "$0")/backup.sh" /usr/local/sbin/konbi-forge-backup
cat > /etc/ssh/sshd_config.d/konbi-backup.conf <<CONF
Match User $user
	ChrootDirectory /srv/backup
	ForceCommand internal-sftp -R
	AuthorizedKeysFile /etc/ssh/authorized_keys.konbi-backup
	AuthenticationMethods publickey
	PasswordAuthentication no
	AllowTcpForwarding no
	X11Forwarding no
	PermitTTY no
CONF
sshd -t
systemctl reload ssh
cat > /etc/systemd/system/konbi-backup.service <<'UNIT'
[Unit]
Description=Prepare forge.konbi.cc's backup in /srv/backup (fetched by the backup server)
[Service]
Type=oneshot
ExecStart=/usr/local/sbin/konbi-forge-backup
Nice=10
IOSchedulingClass=idle
UNIT
cat > /etc/systemd/system/konbi-backup.timer <<'UNIT'
[Unit]
Description=Nightly backup preparation (forge)
[Timer]
OnCalendar=*-*-* 02:50:00
RandomizedDelaySec=300
Persistent=true
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now konbi-backup.timer
echo "ready: first run with 'sudo systemctl start konbi-backup'"
