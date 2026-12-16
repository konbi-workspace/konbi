"""Says whether the server's reverse DNS is right, and what to set at the hosting provider if it is not.

  dns-reverse.py <.env>        run by install.sh once konbi has started, or by hand

It only reads, and never fails an installation: many mail servers refuse mail from an address whose reverse
DNS is not the mail server's name, but konbi works without it."""
import ipaddress
import json
import re
import subprocess
import sys
import urllib.parse
import urllib.request


def lookup(ip):
    """The names published for ip, [] if there are none. Raises if the answer is not known."""
    query = urllib.parse.urlencode({"name": ipaddress.ip_address(ip).reverse_pointer, "type": "PTR"})
    request = urllib.request.Request("https://cloudflare-dns.com/dns-query?" + query, headers={"accept": "application/dns-json"})
    with urllib.request.urlopen(request, timeout=10) as r:
        answer = json.load(r)
    if answer.get("Status") not in (0, 3):  # 3: the name does not exist
        raise OSError(f"DNS status {answer.get('Status')}")
    return [a["data"].rstrip(".").lower() for a in answer.get("Answer", []) if a["type"] == 12]


def message(ip, server, lookup=lookup):
    again = "Check again with: python3 -I scripts/dns-reverse.py .env"
    try:
        names = lookup(ip)
    except (OSError, ValueError) as e:
        return f"Reverse DNS: could not check {ip} ({e}). {again}"
    if names == [server]:
        return f"Reverse DNS: ok, {ip} is {server}"
    today = ", ".join(names) if names else "nothing"
    return (f"\nOne thing left to do, or other mail servers may refuse your mail:\n"
            f"  at the company that hosts this server, set the reverse DNS (also called rDNS or PTR)\n"
            f"    of   {ip}\n    to   {server}\n  (today: {today})\n  {again}")


def own_address():
    out = subprocess.run(["ip", "-4", "route", "get", "1.1.1.1"], capture_output=True, text=True).stdout
    m = re.search(r" src ([0-9.]+)", out)
    return m.group(1) if m else ""


if __name__ == "__main__":
    with open(sys.argv[1]) as f:
        env = dict(re.findall(r"^(BASE_DOMAIN|SERVER_IP)=([^#\s]*)", f.read(), re.M))
    ip = env.get("SERVER_IP", "").strip("\"'") or own_address()
    domain = env.get("BASE_DOMAIN", "").strip("\"'").lower()
    if not domain or not ip or not ipaddress.ip_address(ip).is_global:
        print("Reverse DNS: not checked (no domain, or no public address: set SERVER_IP in .env)")
    else:
        print(message(ip, "stalwart." + domain))
