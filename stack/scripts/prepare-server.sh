#!/bin/sh
# Make a fresh Debian 13 server ready for the stack: Docker (Debian's packages), a DNS resolver
# of its own for the containers, fail2ban for SSH, 4 GB of swap, no answering to LLMNR or mDNS.
# SSH's own settings are left as they are. When the containers' DNS changes, Docker restarts.
# Run it as root on the server; safe to re-run. From the build server:
#   ssh <host> sudo sh -s -- <address never banned> < scripts/prepare-server.sh
# Arguments: addresses fail2ban never bans (give them on every run).
set -eu
[ "$(id -u)" = 0 ] || { echo "run it as root (sudo)" >&2; exit 1; }
export DEBIAN_FRONTEND=noninteractive
apt-get -q update
apt-get -q -y -o DPkg::Lock::Timeout=600 --no-install-recommends install \
  docker.io docker-cli docker-compose apparmor nftables fail2ban unbound dns-root-data \
  curl ca-certificates </dev/null

systemctl enable -q docker
systemctl start docker

# A resolver of the server's own (unbound, asking the DNS itself): the blocklists the mail
# server's spam filter asks refuse queries that come through a hosting company's shared
# resolver. It listens for this machine and its containers only, on Docker's bridge address.
# It asks over IPv4 only: Spamhaus refused it over a hosting company's IPv6 address.
bridge=$(ip -4 -o addr show docker0 | awk '{sub("/.*", "", $4); print $4; exit}')
[ -n "$bridge" ] || { echo "Docker's bridge (docker0) has no address" >&2; exit 1; }
cat > /etc/unbound/unbound.conf.d/konbi.conf <<END
server:
    interface: 127.0.0.1
    interface: $bridge
    ip-freebind: yes
    do-ip6: no
    access-control: 127.0.0.0/8 allow
    access-control: 172.16.0.0/12 allow
    access-control: 192.168.0.0/16 allow
END
systemctl enable -q unbound
systemctl restart unbound     # its start makes the DNSSEC root key, from dns-root-data
unbound-checkconf >/dev/null
# Containers are sent to it only once it resolves (asked on 127.0.0.1: it refuses this machine's
# other addresses) and listens on the bridge.
ss -H -uln | awk '{print $4}' | grep -qx "$bridge:53" || { echo "the resolver doesn't listen on $bridge: containers' DNS left as it was" >&2; exit 1; }
python3 -I - <<'END'
import socket, sys, time
query = b"\x12\x34\x01\x00\x00\x01\x00\x00\x00\x00\x00\x00\x06debian\x03org\x00\x00\x01\x00\x01"
for attempt in range(10):
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.settimeout(3)
    try:
        s.sendto(query, ("127.0.0.1", 53)); answer = s.recv(512)
        if answer[3] & 15 == 0 and answer[6:8] != b"\x00\x00": sys.exit(0)
    except OSError:
        pass
    time.sleep(1)
sys.exit("the resolver doesn't answer: containers' DNS left as it was")
END

# Docker: logs go to the journal (kept across a container's recreation, bounded below); containers ask that resolver.
mkdir -p /etc/docker
changed=$(python3 -I - "$bridge" <<'END'
import json, os, sys
path = "/etc/docker/daemon.json"
old = json.load(open(path)) if os.path.exists(path) else {}
new = {"log-driver": "journald", "log-opts": {"tag": "{{.Name}}"}, **old, "dns": [sys.argv[1]]}
if new != old:
    with open(path, "w") as f: json.dump(new, f, indent=2)
    print("yes")
END
)
[ -z "$changed" ] || systemctl restart docker
# The account that called sudo may use Docker (as good as root: it has sudo already).
[ -z "${SUDO_USER:-}" ] || usermod -aG docker "$SUDO_USER"

[ -f /swapfile ] || { fallocate -l 4G /swapfile; chmod 600 /swapfile; mkswap -q /swapfile; }
swapon --show=NAME --noheadings | grep -qx /swapfile || swapon /swapfile
grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
echo 'vm.swappiness = 10' > /etc/sysctl.d/90-konbi.conf
# The journal holds the system's and every container's logs (access, sign-ins, mail): on disk, across
# reboots and container recreations, at most 1 GB and 90 days. No rate limit: Docker writes every
# container's log as one program, and the default limit would drop lines under load.
mkdir -p /etc/systemd/journald.conf.d
printf '[Journal]\nStorage=persistent\nSystemMaxUse=1G\nMaxRetentionSec=90day\nRateLimitIntervalSec=0\nRateLimitBurst=0\n' > /etc/systemd/journald.conf.d/konbi.conf
systemctl restart systemd-journald
sysctl -q -p /etc/sysctl.d/90-konbi.conf
# Transparent huge pages only where a program asks for them (wiki decision 289): always on, a
# 2 MB page stays whole in memory once one byte of it is touched (Immich, Stalwart, AdGuard...).
printf 'w /sys/kernel/mm/transparent_hugepage/enabled - - - - madvise\n' > /etc/tmpfiles.d/90-konbi-thp.conf
systemd-tmpfiles --create /etc/tmpfiles.d/90-konbi-thp.conf

mkdir -p /etc/systemd/resolved.conf.d
printf '[Resolve]\nLLMNR=no\nMulticastDNS=no\n' > /etc/systemd/resolved.conf.d/90-konbi.conf
systemctl restart systemd-resolved

# Five failed SSH sign-ins within ten minutes: the address is shut out for an hour.
cat > /etc/fail2ban/jail.d/konbi.local <<END
[DEFAULT]
ignoreip = 127.0.0.1/8 ::1 $*

[sshd]
enabled = true
backend = systemd
maxretry = 5
findtime = 10m
bantime = 1h
END
systemctl enable -q fail2ban
systemctl restart fail2ban
echo "server ready"
