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
  printf '\nBefore going on, the DNS records of your domain must exist (see https://docs.konbi.cc/installation/03-dns/),\nor konbi cannot get its certificates. Press Enter when they do. '
  read -r _ </dev/tty
fi

say "Fetching the images and plugins"
./scripts/fetch.sh
say "Starting konbi"
./scripts/up.sh
