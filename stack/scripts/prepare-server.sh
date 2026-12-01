#!/bin/sh
# Make a fresh Debian 13 server ready for the stack: Docker (Debian's packages), fail2ban for
# SSH, 4 GB of swap, no answering to LLMNR or mDNS. SSH's own settings are left as they are.
# Run it as root on the server; safe to re-run. From the build server:
#   ssh <host> sudo sh -s -- <address never banned> < scripts/prepare-server.sh
# Arguments: addresses fail2ban never bans (give them on every run).
set -eu
[ "$(id -u)" = 0 ] || { echo "run it as root (sudo)" >&2; exit 1; }
export DEBIAN_FRONTEND=noninteractive
apt-get -q update
apt-get -q -y -o DPkg::Lock::Timeout=600 --no-install-recommends install \
  docker.io docker-cli docker-compose apparmor nftables fail2ban </dev/null

# Docker's logs are rotated (they grow without end otherwise).
if [ ! -f /etc/docker/daemon.json ]; then
  mkdir -p /etc/docker
  echo '{"log-driver": "local"}' > /etc/docker/daemon.json
  systemctl restart docker
fi
systemctl enable -q docker
# The account that called sudo may use Docker (as good as root: it has sudo already).
[ -z "${SUDO_USER:-}" ] || usermod -aG docker "$SUDO_USER"

[ -f /swapfile ] || { fallocate -l 4G /swapfile; chmod 600 /swapfile; mkswap -q /swapfile; }
swapon --show=NAME --noheadings | grep -qx /swapfile || swapon /swapfile
grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
echo 'vm.swappiness = 10' > /etc/sysctl.d/90-konbi.conf
sysctl -q -p /etc/sysctl.d/90-konbi.conf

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
