"""Put every konbi member in Bulwark's directory (Contacts > Directory).

The directory lists the accounts Stalwart knows. Stalwart creates an account from
LLDAP only when it first needs it (the person signs in, or mail is addressed to
them), so a new member is missing until then. This asks Stalwart, over SMTP, whether
it would accept mail for each member of the `konbi` group (and the group addresses):
MAIL FROM, RCPT TO, RSET. Nothing is sent; the lookup creates or refreshes the account.

It also keeps the team address book (konbi@'s, shared with every member) holding
one card per member, from LLDAP: name and email. Cards it made have the uid
`konbi-member-<uid>`; it updates them and removes those of people who left the
group, and never touches other cards.

Dev only: it writes the address book as the test user alice (a member). In
production use a service account in the konbi group instead.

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
data = post("/api/graphql", {"query": "{ groups { displayName users { id email displayName firstName lastName } attributes { name value } } }"}, token)["data"]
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
if out.returncode: sys.exit(out.returncode)

# The team address book: one card per member.
import base64
JMAP = f"https://stalwart.{env['BASE_DOMAIN']}"
AUTH = "Basic " + base64.b64encode(f"alice:{env['TEST_USER_PASSWORD']}".encode()).decode()
USING = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:contacts"]
def jmap(calls):
    req = urllib.request.Request(JMAP + "/jmap/", data=json.dumps({"using": USING, "methodCalls": calls}).encode(),
                                 headers={"Content-Type": "application/json", "Authorization": AUTH})
    res = json.load(urllib.request.urlopen(req))["methodResponses"]
    for name, body, _ in res:
        if name == "error": raise RuntimeError(json.dumps(body))
    return res
session = json.load(urllib.request.urlopen(urllib.request.Request(JMAP + "/jmap/session", headers={"Authorization": AUTH})))
team_addr = next((a["value"][0] for a in group.get("attributes") or [] if a["name"] == "mail" and a["value"]), None)
acc = next((k for k, a in session["accounts"].items() if a["name"] == team_addr), None)
if not acc: sys.exit(f"team account {team_addr} not visible to the sync user")
book = next(b for b in jmap([["AddressBook/get", {"accountId": acc}, "a"]])[0][1]["list"] if b.get("isDefault"))["id"]
have = {}
for c in jmap([["ContactCard/query", {"accountId": acc}, "q"],
               ["ContactCard/get", {"accountId": acc, "#ids": {"resultOf": "q", "name": "ContactCard/query", "path": "/ids"},
                                    "properties": ["id", "uid"]}, "g"]])[1][1]["list"]:
    if str(c.get("uid", "")).startswith("konbi-member-"): have[c["uid"]] = c["id"]

def card(u):
    name = {"full": u.get("displayName") or u["id"]}
    parts = [p for p in ((u.get("firstName"), "given"), (u.get("lastName"), "surname")) if p[0]]
    if parts: name["components"] = [{"kind": k, "value": v} for v, k in parts]
    return {"@type": "Card", "version": "1.0", "kind": "individual", "uid": f"konbi-member-{u['id']}",
            "addressBookIds": {book: True}, "name": name, "emails": {"work": {"address": u["email"]}}}

create, update, keep = {}, {}, set()
for u in group["users"]:
    if not u.get("email"): continue
    c = card(u); keep.add(c["uid"])
    if c["uid"] in have: update[have[c["uid"]]] = {k: v for k, v in c.items() if k not in ("uid", "@type", "version")}
    else: create[u["id"]] = c
destroy = [cid for uid, cid in have.items() if uid not in keep]
r = jmap([["ContactCard/set", {"accountId": acc, "create": create, "update": update, "destroy": destroy}, "s"]])[0][1]
bad = {**(r.get("notCreated") or {}), **(r.get("notUpdated") or {}), **(r.get("notDestroyed") or {})}
print(f"team address book ({team_addr}): {len(r.get('created') or {})} added, {len(r.get('updated') or {})} updated, {len(r.get('destroyed') or [])} removed")
if bad: sys.exit(f"not saved: {json.dumps(bad)}")
