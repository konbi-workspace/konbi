#!/bin/sh
# The A records of the stack: stalwart.<domain>, mail., auth., ldap., files., dav., photos., text., draw.
# (and meet. / vault. with --all). Written at the DNS provider that Stalwart's own DNS management
# talks to, or printed as a zone file when there is none. Safe to re-run: an A record already at
# a name gets the new address. Then the mail domain's MX and DMARC: created if there is none; an MX that
# points elsewhere is replaced only on a "yes"; a DMARC that exists is never touched. README, "DNS records".
#
#   scripts/dns.sh            write them (DNS_PROVIDER set in .env), or print them (no provider)
#   scripts/dns.sh --print    print them as a zone file, write nothing
#
# .env: DNS_PROVIDER (cloudflare, hetzner, gandi, desec, ovh, ... ; see dns/src/main.rs), DNS_TOKEN
# (or DNS_KEY, DNS_SECRET, DNS_CONSUMER_KEY, DNS_ENDPOINT for those that ask for more), DNS_ZONE
# (default BASE_DOMAIN), SERVER_IP (default: this machine's address towards the internet).
set -eu
cd "$(dirname "$0")/.."
. ./.env
names="stalwart mail auth ldap files dav photos text draw"
mode=write
for a in "$@"; do
  case $a in
    --print) mode=print ;;
    --all) names="$names meet vault" ;;
    *) echo "usage: scripts/dns.sh [--print] [--all]" >&2; exit 2 ;;
  esac
done
zone=${DNS_ZONE:-$BASE_DOMAIN}
ip=${SERVER_IP:-$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p')}
[ -n "$ip" ] || { echo "SERVER_IP is not set in .env and the address could not be found" >&2; exit 1; }
# names relative to the zone: with a zone above BASE_DOMAIN (zone exemple.fr, apps under cloud.exemple.fr) they carry the difference
case $BASE_DOMAIN in
  "$zone") under="" ;;
  *."$zone") under=".${BASE_DOMAIN%."$zone"}" ;;
  *) echo "BASE_DOMAIN ($BASE_DOMAIN) is not in the zone $zone (DNS_ZONE)" >&2; exit 1 ;;
esac
rel=""; for n in $names; do rel="$rel $n$under"; done
provider=${DNS_PROVIDER:-}
[ -n "$provider" ] || { [ -z "${CLOUDFLARE_API_TOKEN:-}" ] || { provider=cloudflare; DNS_TOKEN=${DNS_TOKEN:-$CLOUDFLARE_API_TOKEN}; }; }
[ "$mode" = write ] || provider=none
[ -n "$provider" ] || { provider=none; echo "no DNS_PROVIDER in .env: here are the records to create" >&2; }
IMAGE=konbi-dns:0.2.1
docker image inspect "$IMAGE" >/dev/null 2>&1 || { echo "building $IMAGE (a few minutes, once)..." >&2; docker build -q -t "$IMAGE" dns/ >/dev/null; }
docker run --rm -e DNS_PROVIDER="$provider" -e DNS_TOKEN="${DNS_TOKEN:-}" -e DNS_KEY="${DNS_KEY:-}" \
  -e DNS_SECRET="${DNS_SECRET:-}" -e DNS_CONSUMER_KEY="${DNS_CONSUMER_KEY:-}" -e DNS_ENDPOINT="${DNS_ENDPOINT:-}" \
  -e DNS_TTL="${DNS_TTL:-300}" "$IMAGE" "$zone" "$ip" $rel

# MX and DMARC of the mail domain: created when there is none, never changed without asking.
DNS_PROVIDER="$provider" DNS_TOKEN="${DNS_TOKEN:-}" DNS_KEY="${DNS_KEY:-}" DNS_SECRET="${DNS_SECRET:-}" \
  DNS_CONSUMER_KEY="${DNS_CONSUMER_KEY:-}" DNS_ENDPOINT="${DNS_ENDPOINT:-}" DNS_TTL="${DNS_TTL:-300}" \
  python3 -I scripts/dns-mail.py "$IMAGE" "$zone" "${MAIL_DOMAIN:-$BASE_DOMAIN}" "stalwart.$BASE_DOMAIN"
