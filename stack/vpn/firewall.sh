#!/bin/sh
# The VPN's rules, in place before WG Portal starts (they name wg0 before it exists), so that
# nothing done on its admin pages can take them away. VPN devices reach the internet only:
# nothing inside the stack, no other device, and no mail to other servers (port 25).
set -eu
iptables -A INPUT -i wg0 -j DROP
for net in 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 100.64.0.0/10 169.254.0.0/16 127.0.0.0/8; do
  iptables -A FORWARD -i wg0 -d "$net" -j REJECT
done
iptables -A FORWARD -i wg0 -p tcp --dport 25 -j REJECT
iptables -t nat -A POSTROUTING -o eth+ -j MASQUERADE
# IPv6 goes into the tunnel and is refused there: nothing leaks past it, and apps fall back to IPv4.
ip6tables -A INPUT -i wg0 -j DROP
ip6tables -A FORWARD -i wg0 -j REJECT
exec /app/wg-portal
