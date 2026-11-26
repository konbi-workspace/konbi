"""Put every konbi member in Bulwark's directory (Contacts > Directory).

The directory lists the accounts Stalwart knows. Stalwart creates an account from
LLDAP only when it first needs it (the person signs in, or mail is addressed to
them), so a new member is missing until then. This asks Stalwart, over SMTP, whether
it would accept mail for each member of the `konbi` group (and the group addresses):
MAIL FROM, RCPT TO, RSET. Nothing is sent; the lookup creates or refreshes the account.

Idempotent. Usage: python3 -I scripts/sync-directory.py   (reads ../.env; run by up.sh)
"""
import json, os, re, subprocess, sys, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
env = {}
for line in open(os.path.join(HERE, "..", ".env")):
    m = re.match(r"^([A-Z_][A-Z0-9_]*)=([^#\s]*)", line)
    if m: env[m.group(1)] = m.group(2)
URL = "http://127.0.0.1:17170"   # LLDAP's host-only port
GROUP = "konbi"

def post(path, body, token=None):
    h = {"Content-Type": "application/json"}
    if token: h["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(URL + path, data=json.dumps(body).encode(), headers=h)
    return json.load(urllib.request.urlopen(req))

token = post("/auth/simple/login", {"username": "admin", "password": env["LLDAP_ADMIN_PASSWORD"]})["token"]
data = post("/api/graphql", {"query": "{ groups { displayName users { id email } attributes { name value } } }"}, token)["data"]
group = next((g for g in data["groups"] if g["displayName"] == GROUP), None)
if not group: sys.exit(f"no LLDAP group {GROUP}")
addresses = sorted({u["email"] for u in group["users"] if u.get("email")})
# Group addresses too (konbi@ and any other group with a mail attribute).
for g in data["groups"]:
    for a in g.get("attributes") or []:
        if a["name"] == "mail" and a["value"]: addresses.append(a["value"][0])

probe = """
import smtplib, sys
s = smtplib.SMTP('stalwart', 25, timeout=20); s.ehlo()
for a in sys.argv[1:]:
    s.mail('<>'); code, _ = s.rcpt(a); s.rset()
    print(('ok     ' if code == 250 else f'refused {code} ') + a)
s.quit()
"""
out = subprocess.run(["docker", "run", "--rm", "--network", "konbi_default", "python:3.13-alpine",
                      "python", "-I", "-c", probe, *addresses], capture_output=True, text=True)
print(out.stdout.strip() or out.stderr.strip())
sys.exit(out.returncode)
