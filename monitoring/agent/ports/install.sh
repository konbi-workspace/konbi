#!/bin/sh
# Counts new connections from the Internet, per port and per source, and reports them every 5 minutes.
# The nftables table only counts (policy accept, no drop). Run as root, from this folder.
# usage: sh install.sh "<own addresses, comma separated>"     Remove: nft delete table inet konbi_watch
set -eu
IF=$(ip -4 route show default | awk '{print $5; exit}')
OWN=${1:-127.0.0.1}
mkdir -p /etc/konbi
cat > /etc/konbi/watch.nft <<X
table inet konbi_watch
delete table inet konbi_watch
table inet konbi_watch {
  set tcp_ports { type inet_service; size 65535; flags dynamic; counter; }
  set udp_ports { type inet_service; size 65535; flags dynamic; counter; }
  set src4 { type ipv4_addr; size 65535; flags dynamic; counter; }
  chain pre {
    type filter hook prerouting priority -150; policy accept;
    iifname != "$IF" return
    meta nfproto != ipv4 return
    ip saddr { $OWN } return
    fib daddr type != local return
    ct state != new return
    tcp flags & (syn | ack) == syn add @tcp_ports { tcp dport } add @src4 { ip saddr }
    meta l4proto udp add @udp_ports { udp dport } add @src4 { ip saddr }
  }
}
X
nft -c -f /etc/konbi/watch.nft
install -m 755 ports.py /usr/local/bin/konbi-ports
cat > /etc/systemd/system/konbi-ports-table.service <<X
[Unit]
Description=konbi: nftables counters of incoming connections
After=network-pre.target nftables.service
[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/sbin/nft -f /etc/konbi/watch.nft
[Install]
WantedBy=multi-user.target
X
cat > /etc/systemd/system/konbi-ports.service <<X
[Unit]
Description=konbi: incoming connections for the monitoring page
After=konbi-ports-table.service
[Service]
Type=oneshot
Nice=10
ExecStart=/usr/local/bin/konbi-ports
X
cat > /etc/systemd/system/konbi-ports.timer <<X
[Unit]
Description=konbi: incoming connections, every 5 minutes
[Timer]
OnBootSec=2min
OnUnitActiveSec=5min
[Install]
WantedBy=timers.target
X
systemctl daemon-reload
systemctl enable konbi-ports-table.service >/dev/null 2>&1
systemctl restart konbi-ports-table.service
systemctl enable --now konbi-ports.timer >/dev/null 2>&1
sleep "${WAIT:-20}"
systemctl start konbi-ports.service
journalctl -u konbi-ports.service -o cat --no-pager | grep ports24 | tail -1 | cut -c1-500
