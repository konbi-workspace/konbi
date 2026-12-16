"""The mail domain's MX and DMARC records, for scripts/dns.sh.

  dns-mail.py <image> <zone> <mail domain> <mail server's name>

An MX is created when the domain has none, and replaced only if the person answers yes: replacing it moves
where the domain's mail arrives. A DMARC record is created when there is none and never touched otherwise.
When the DNS cannot be asked, nothing is written. With DNS_PROVIDER=none, the records are printed."""
import json
import os
import subprocess
import sys
import urllib.parse
import urllib.request

TYPES = {"MX": 15, "TXT": 16}


def lookup(name, kind):
    """The values published for name, [] if there are none. Raises if the answer is not known."""
    url = "https://cloudflare-dns.com/dns-query?" + urllib.parse.urlencode({"name": name, "type": kind})
    with urllib.request.urlopen(urllib.request.Request(url, headers={"accept": "application/dns-json"}), timeout=10) as r:
        answer = json.load(r)
    if answer.get("Status") not in (0, 3):  # 3: the name does not exist
        raise OSError(f"DNS status {answer.get('Status')}")
    return [a["data"] for a in answer.get("Answer", []) if a["type"] in (TYPES[kind], 5)]


def confirm(question):
    try:
        with open("/dev/tty", "r+") as tty:
            tty.write(question)
            tty.flush()
            return tty.readline().strip().lower() in ("y", "yes", "o", "oui")
    except OSError:
        return False  # nobody to ask


def run(image, zone, domain, server, provider, lookup=lookup, confirm=confirm, write=None, say=print):
    dmarc_name = f"_dmarc.{domain}"
    dmarc = f"v=DMARC1; p=quarantine; rua=mailto:postmaster@{domain}"
    by_hand = [f"{domain}.\tIN\tMX\t10 {server}.", f'{dmarc_name}.\tIN\tTXT\t"{dmarc}"']
    if provider == "none":
        for line in by_hand:
            say(line)
        return 0
    if domain != zone and not domain.endswith("." + zone):
        say(f"{domain} is not in the zone {zone}: create these two records yourself:")
        for line in by_hand:
            say(line)
        return 0
    write = write or (lambda args: subprocess.call(
        ["docker", "run", "--rm"] + [x for v in ("DNS_PROVIDER", "DNS_TOKEN", "DNS_KEY", "DNS_SECRET", "DNS_CONSUMER_KEY", "DNS_ENDPOINT", "DNS_TTL") for x in ("-e", v)]
        + [image, zone] + args) == 0)
    ok = True
    try:
        mx = lookup(domain, "MX")
    except (OSError, ValueError) as e:
        say(f"MX: could not check what {domain} has today ({e}). Nothing written; run scripts/dns.sh again.")
    else:
        hosts = [v.split()[-1].rstrip(".").lower() for v in mx]
        if hosts == [server.lower()]:
            say(f"MX: {domain} already points to {server}")
        elif not mx or confirm(f"\nMail for {domain} is delivered today to: {', '.join(mx)}\n"
                               f"Make it arrive on konbi ({server}) now? Create the accounts first if people use these addresses. [y/N] "):
            ok = write(["--mx", domain, "10", server]) and ok
        else:
            say(f"MX: left as it is. When you want {domain}'s mail on konbi, run scripts/dns.sh again and answer y.")
    try:
        txt = lookup(dmarc_name, "TXT")
    except (OSError, ValueError) as e:
        say(f"DMARC: could not check {dmarc_name} ({e}). Nothing written; run scripts/dns.sh again.")
    else:
        if txt:
            say(f"DMARC: {dmarc_name} already exists, left as it is")
        else:
            ok = write(["--txt", dmarc_name, dmarc]) and ok
    return 0 if ok else 1


if __name__ == "__main__":
    image, zone, domain, server = sys.argv[1:5]
    sys.exit(run(image, zone.lower(), domain.lower(), server, os.environ.get("DNS_PROVIDER") or "none"))
