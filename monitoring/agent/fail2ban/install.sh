#!/bin/sh
# Installs fail2ban (if missing) and its probe on this machine. Run as root, from this folder.
# usage: sh install.sh "<addresses never to ban, space separated>"
set -eu
if ! command -v fail2ban-client >/dev/null; then
  apt-get update -qq; DEBIAN_FRONTEND=noninteractive apt-get install -y -qq fail2ban python3-systemd >/dev/null 2>&1
fi
J=/etc/fail2ban/jail.d/konbi.local
if ! fail2ban-client status sshd >/dev/null 2>&1 || [ -f "$J" ]; then
  printf '[DEFAULT]\nignoreip = 127.0.0.1/8 ::1 %s\nbanaction = nftables-multiport\n\n[sshd]\nenabled = true\nbackend = systemd\nmaxretry = 5\nfindtime = 10m\nbantime = 1h\n' "${1:-}" > "$J"
  systemctl enable fail2ban >/dev/null 2>&1; systemctl restart fail2ban
fi
install -m 755 probe.py /usr/local/bin/konbi-fail2ban-probe
# SSH attempts and their countries (local DB-IP Lite database)
python3 -c "import maxminddb" 2>/dev/null || { apt-get update -qq; DEBIAN_FRONTEND=noninteractive apt-get install -y -qq python3-maxminddb >/dev/null 2>&1; }
DB=/var/lib/konbi/dbip-country.mmdb
if [ ! -s "$DB" ]; then
  mkdir -p /var/lib/konbi
  curl -fsSL "https://download.db-ip.com/free/dbip-country-lite-$(date +%Y-%m).mmdb.gz" | gunzip > "$DB.new" && [ -s "$DB.new" ] && mv "$DB.new" "$DB" || { rm -f "$DB.new"; echo "no country database: countries will show as unknown"; }
fi
install -m 755 attempts.py /usr/local/bin/konbi-ssh-attempts
cat > /etc/systemd/system/konbi-ssh-attempts.service <<X
[Unit]
Description=konbi: failed SSH sign-ins for the monitoring page
[Service]
Type=oneshot
Nice=10
ExecStart=/usr/local/bin/konbi-ssh-attempts
X
cat > /etc/systemd/system/konbi-ssh-attempts.timer <<X
[Unit]
Description=konbi: failed SSH sign-ins, every 5 minutes
[Timer]
OnBootSec=2min
OnUnitActiveSec=5min
[Install]
WantedBy=timers.target
X
cat > /etc/systemd/system/konbi-fail2ban.service <<X
[Unit]
Description=konbi: fail2ban state for the monitoring page
[Service]
Type=oneshot
ExecStart=/usr/local/bin/konbi-fail2ban-probe
X
cat > /etc/systemd/system/konbi-fail2ban.timer <<X
[Unit]
Description=konbi: fail2ban state, every minute
[Timer]
OnBootSec=1min
OnUnitActiveSec=1min
[Install]
WantedBy=timers.target
X
systemctl daemon-reload
systemctl enable --now konbi-fail2ban.timer konbi-ssh-attempts.timer >/dev/null 2>&1
sleep 4; systemctl start konbi-fail2ban.service konbi-ssh-attempts.service
journalctl -u konbi-ssh-attempts.service -n 5 -o cat --no-pager | grep ssh | tail -1 | cut -c1-500
journalctl -u konbi-fail2ban.service -n 5 -o cat --no-pager | grep f2b | tail -1
