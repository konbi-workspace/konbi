#!/bin/sh
# Installs the per-minute status probe for the monitoring page. Run as root, from this folder.
set -eu
install -m 755 status.py /usr/local/bin/konbi-status
cat > /etc/systemd/system/konbi-status.service <<X
[Unit]
Description=konbi: machine status for the monitoring page
[Service]
Type=oneshot
Nice=10
ExecStart=/usr/local/bin/konbi-status
X
cat > /etc/systemd/system/konbi-status.timer <<X
[Unit]
Description=konbi: machine status, every minute
[Timer]
OnBootSec=1min
OnUnitActiveSec=1min
[Install]
WantedBy=timers.target
X
systemctl daemon-reload
systemctl enable --now konbi-status.timer >/dev/null 2>&1
/usr/local/bin/konbi-status | cut -c1-900
systemctl start konbi-status.service
