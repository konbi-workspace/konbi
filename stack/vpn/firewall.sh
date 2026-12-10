#!/bin/sh
# The VPN's rules, in place before WG Portal starts (they name wg0 before it exists), so that
# nothing done on its admin pages can take them away. VPN devices reach the internet only:
# nothing inside the stack, no other device, and no mail to other servers (port 25). One thing
# besides: names. Devices ask 10.13.13.1, which is passed to the server's own resolver
# (unbound, scripts/prepare-server.sh) or to VPN_DNS.
set -eu
dns=${VPN_DNS:-172.17.0.1}
for proto in udp tcp; do
  iptables -t nat -A PREROUTING -i wg0 -d 10.13.13.1 -p $proto --dport 53 -j DNAT --to-destination "$dns"
  iptables -A FORWARD -i wg0 -d "$dns" -p $proto --dport 53 -j ACCEPT
done
iptables -A INPUT -i wg0 -p tcp -j REJECT --reject-with tcp-reset   # at once: a phone tries DNS over TLS first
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
