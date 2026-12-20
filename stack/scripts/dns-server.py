"""The DNS provider for Stalwart's own records (DKIM, SPF, TLS reports) and its DNS-01 certificates.

  python3 -I scripts/dns-server.py --check          exit 0 if .env names a provider Stalwart can use, else 3
  python3 -I scripts/dns-server.py <template>       the template rendered (scripts/render.py) with DNS_SERVER_KEY and
                                                    DNS_SERVER_OBJECT filled in for that provider

Provider: DNS_PROVIDER, or Cloudflare when only CLOUDFLARE_API_TOKEN is set (what installs made before
DNS_PROVIDER have). The secrets stay in the environment of the mail server (compose.yaml): the object
names the variable, it never holds the secret. Stalwart has no object for every provider scripts/dns.sh
writes A records to (ionos-cloud, wedos, regfish): for those the DKIM records are copied by hand."""
import json, os, re, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
env = {}
for line in open(os.path.join(HERE, "..", ".env")):
    m = re.match(r"^([A-Z_][A-Z0-9_]*)=([^#\s]*)", line)
    if m: env[m.group(1)] = m.group(2)
env.update(os.environ)

# our name -> Stalwart's DnsServer type; the ones with a single secret
ONE = {"cloudflare": "Cloudflare", "digitalocean": "DigitalOcean", "desec": "DeSEC", "bunny": "Bunny", "linode": "Linode",
       "gandi": "GandiV5", "hetzner": "Hetzner", "vultr": "Vultr", "scaleway": "Scaleway", "gcore": "Gcore", "ionos": "Ionos",
       "infomaniak": "Infomaniak", "ns1": "Ns1", "netlify": "Netlify", "dreamhost": "Dreamhost", "hostinger": "Hostinger",
       "hostingde": "HostingDe", "arvancloud": "ArvanCloud", "safedns": "Safedns", "namesilo": "NameSilo", "dynu": "Dynu", "netcup": "Netcup"}
KEYED = {"porkbun": "Porkbun", "godaddy": "Godaddy"}
OWN_FIELD = {"netcup": "apiKey"}      # one secret, but not called "secret" in Stalwart's object (netcup's REST API)

def secret(var): return {"@type": "EnvironmentVariable", "variableName": var}

def server():
    provider = env.get("DNS_PROVIDER", "").lower()
    if not provider and env.get("CLOUDFLARE_API_TOKEN"): provider = "cloudflare"
    if provider in ONE:
        # Cloudflare keeps the variable older installs use, so that nothing changes for them
        var = "CLOUDFLARE_API_TOKEN" if provider == "cloudflare" else "DNS_TOKEN"
        if not env.get(var): sys.exit(f"{var} is not set in .env")
        kind = ONE[provider]
        return f"dns-{provider}", {"@type": kind, "description": kind, OWN_FIELD.get(provider, "secret"): secret(var)}
    if provider in KEYED:
        for need in ("DNS_KEY", "DNS_SECRET"):
            if not env.get(need): sys.exit(f"{need} is not set in .env")
        kind = KEYED[provider]
        return f"dns-{provider}", {"@type": kind, "description": kind, "apiKeyId": env["DNS_KEY"], "secret": secret("DNS_SECRET")}
    if provider == "ovh":
        for need in ("DNS_KEY", "DNS_SECRET", "DNS_CONSUMER_KEY"):
            if not env.get(need): sys.exit(f"{need} is not set in .env")
        return "dns-ovh", {"@type": "Ovh", "description": "Ovh", "applicationKey": env["DNS_KEY"],
                           "applicationSecret": secret("DNS_SECRET"), "consumerKey": secret("DNS_CONSUMER_KEY"),
                           "ovhEndpoint": env.get("DNS_ENDPOINT") or "ovh-eu"}
    return None

if len(sys.argv) == 2 and sys.argv[1] == "--check":
    sys.exit(0 if server() else 3)
if len(sys.argv) != 2: sys.exit(__doc__)
found = server()
if not found: sys.exit(3)
key, obj = found
out = subprocess.run([sys.executable, "-I", os.path.join(HERE, "render.py"), sys.argv[1]], check=True, capture_output=True, text=True,
                     env={**os.environ, "DNS_SERVER_KEY": key, "DNS_SERVER_OBJECT": json.dumps(obj, separators=(",", ":"))})
sys.stdout.write(out.stdout)
