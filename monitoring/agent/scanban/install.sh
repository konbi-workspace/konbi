#!/bin/sh
# Run as root on the server: sh install.sh <IPv4 addresses never banned...>
# Open ports are written in scanban.nft: add one there before opening a new service.
set -eu
[ $# -gt 0 ] || { echo "give the addresses never to ban (yours first)" >&2; exit 1; }
here=$(dirname "$0")
iface=$(ip -4 route show default | awk '{print $5; exit}')
never=$(printf '%s, ' "$@"); never=${never%, }
mkdir -p /etc/konbi
sed "s|@IFACE@|$iface|; s|@NEVER4@|$never|" "$here/scanban.nft" > /etc/konbi/scanban.nft
nft -c -f /etc/konbi/scanban.nft
install -m 644 "$here/konbi-scanban.service" /etc/systemd/system/
systemctl daemon-reload
systemctl enable -q konbi-scanban
systemctl restart konbi-scanban
