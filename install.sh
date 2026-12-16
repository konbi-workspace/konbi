#!/bin/sh
# Install konbi, or update it, on a Debian 13 server. Run it as your own user (not root), with sudo:
#   curl -fsSL https://forge.konbi.cc/konbi/infra/raw/branch/main/install.sh | sh
# The same command updates a server already installed: it takes the latest stack, the versions in
# release.lock, and restarts what changed. Your settings (.env) and secrets are never replaced.
# Steps: fetch the stack, prepare the server (once), ask the settings (once), fetch the images
# and plugins, start. It stops where you have something to do and tells you what, then run it again.
set -eu
FORGE=${KONBI_FORGE:-https://forge.konbi.cc}
DIR=${KONBI_DIR:-$HOME/konbi}
say() { printf '\n== %s\n' "$*"; }
die() { printf 'konbi: %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" != 0 ] || die "run it as your own user, not root (it uses sudo when it needs to)"
command -v sudo >/dev/null || die "sudo is missing: install it, and let your account use it"
command -v curl >/dev/null || sudo apt-get install -y curl

say "Fetching konbi from $FORGE"
mkdir -p "$DIR" && cd "$DIR"
curl -fsSL "$FORGE/konbi/infra/archive/main.tar.gz" | tar -xz --strip-components=1 infra/stack
cd stack

if ! command -v docker >/dev/null 2>&1; then
  say "Preparing the server (Docker, DNS resolver, fail2ban, swap)"
  # The address you are connected from is never banned by fail2ban.
  here=${SSH_CLIENT%% *}
  sudo sh scripts/prepare-server.sh $here
  printf '\nThe server is ready. Sign out and sign back in (Docker needs your new group), then run the same command again.\n'
  exit 0
fi
docker info >/dev/null 2>&1 || die "your account cannot use Docker yet: sign out and sign back in, then run this again"

if [ ! -f .env ]; then
  say "Your settings"
  ( : </dev/tty ) 2>/dev/null || die "no terminal to ask the questions: run it from an SSH session"
  python3 -I scripts/configure.py </dev/tty
  touch .dns-pending     # until the DNS records exist: a second run picks it up again
fi

say "Fetching the images and plugins"
./scripts/fetch.sh

if [ -f .dns-pending ]; then
  # konbi gets its certificates only for names that already point at this server.
  if grep -q '^DNS_PROVIDER=.' .env; then
    say "Writing the DNS records (A records of the apps, at your DNS provider)"
    ./scripts/dns.sh || die "the DNS records were not written: see the message above, fix it, then run this again"
  else
    say "DNS records to create (at your DNS provider)"
    ./scripts/dns.sh --print
    printf '\nCreate these records, and the others of https://docs.konbi.cc/installation/03-dns/ (MX, SPF, DKIM, DMARC).\nKonbi cannot get its certificates before they exist. Press Enter when they do. '
    read -r _ </dev/tty
  fi
  rm -f .dns-pending
fi
say "Starting konbi"
./scripts/up.sh
python3 -I scripts/dns-reverse.py .env || true
