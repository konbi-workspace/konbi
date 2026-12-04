"""Put every konbi member in Bulwark's directory and in the team address book.

Directory (Contacts > Directory): it lists the accounts Stalwart knows, and Stalwart
creates one from LLDAP only when it first needs it (the person signs in, or mail is
addressed to them). So this asks Stalwart, over SMTP, whether it would accept mail for
each member of the `konbi` group and for each group address: MAIL FROM, RCPT TO, RSET.
Nothing is sent; the lookup creates or refreshes the account.

Team address book (konbi@'s, shared with every member): one card per member, from
LLDAP (name and email). The cards made here have the uid `konbi-member-<uid>`; only
those are added, changed or removed.

It writes that book as the service account `directory-sync` (scripts/seed-lldap.py), a
member of `konbi`, which gets no card of its own. As a member, that account can also
read what the team shares through konbi@ (mail, calendar, contacts).

Idempotent. Usage: python3 -I scripts/sync-directory.py   (reads ../.env; run by up.sh)
"""
import base64, json, os, re, subprocess, sys, urllib.error, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
LLDAP = "http://127.0.0.1:17170"   # LLDAP's host-only port
ACCOUNT = "directory-sync"
CARD = "konbi-member-"
USING = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:contacts"]
PROBE = """
import smtplib, sys
s = smtplib.SMTP('stalwart', 25, timeout=20); s.ehlo()
for a in sys.argv[1:]:
    s.mail('<>'); code, _ = s.rcpt(a); s.rset()
    print(('ok     ' if code == 250 else f'refused {code} ') + a)
s.quit()
"""

def read_env():
    env = {}
    for line in open(os.path.join(HERE, "..", ".env")):
        m = re.match(r"^([A-Z_][A-Z0-9_]*)=([^#\s]*)", line)
        if m: env[m.group(1)] = m.group(2)
    return env

def request(url, body=None, auth=None):
    headers = {"Content-Type": "application/json", **({"Authorization": auth} if auth else {})}
    req = urllib.request.Request(url, data=None if body is None else json.dumps(body).encode(), headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=30) as r: return json.load(r)
    except urllib.error.HTTPError as e:
        sys.exit(f"{url}: HTTP {e.code}" + (f" ({ACCOUNT} can't sign in: run scripts/seed-lldap.py)" if e.code == 401 else ""))
    except OSError as e:
        sys.exit(f"{url}: {e}")

def attribute(group, name):
    return next((a["value"][0] for a in group.get("attributes") or [] if a["name"] == name and a["value"]), None)

def directory(env):
    """The team group (.env TEAM_NAME, its members) and every group, from LLDAP."""
    name = env.get("TEAM_NAME") or "konbi"
    token = request(LLDAP + "/auth/simple/login", {"username": "admin", "password": env["LLDAP_ADMIN_PASSWORD"]})["token"]
    query = "{ groups { displayName users { id email displayName firstName lastName } attributes { name value } } }"
    groups = request(LLDAP + "/api/graphql", {"query": query}, f"Bearer {token}")["data"]["groups"]
    team = next((g for g in groups if g["displayName"] == name), None)
    if not team: sys.exit(f"no LLDAP group {name}: run scripts/seed-lldap.py")
    if not any(u["id"] == ACCOUNT for u in team["users"]): sys.exit(f"{ACCOUNT} is not in {name}: run scripts/seed-lldap.py")
    return team, groups

def ask_stalwart(addresses):
    """Make Stalwart look each address up (it creates or refreshes the account)."""
    out = subprocess.run(["docker", "run", "--rm", "--network", "konbi_default", "python:3.13-alpine",
                          "python", "-I", "-c", PROBE, *addresses], capture_output=True, text=True)
    print(out.stdout.strip() or out.stderr.strip())
    if out.returncode: sys.exit(out.returncode)

class AddressBook:
    """The default address book of one account, over JMAP."""
    def __init__(self, url, user, password, owner):
        self.url = url
        self.auth = "Basic " + base64.b64encode(f"{user}:{password}".encode()).decode()
        session = request(url + "/jmap/session", auth=self.auth)
        core = session["capabilities"]["urn:ietf:params:jmap:core"]
        self.max_get, self.max_set = core.get("maxObjectsInGet", 500), core.get("maxObjectsInSet", 500)
        self.account = next((k for k, a in session["accounts"].items() if a["name"] == owner), None)
        if not self.account: sys.exit(f"{user} doesn't see the team account {owner}")
        books = self.call("AddressBook/get", {})["list"]
        self.book = next((b["id"] for b in books if b.get("isDefault")), None)
        if not self.book: sys.exit(f"{owner} has no default address book")

    def call(self, method, args):
        body = {"using": USING, "methodCalls": [[method, {"accountId": self.account, **args}, "0"]]}
        name, result, _ = request(self.url + "/jmap/", body, self.auth)["methodResponses"][0]
        if name == "error": sys.exit(f"{method}: {json.dumps(result)}")
        return result

    def cards(self):
        """Every card, a page at a time (the book also holds the team's other contacts)."""
        position = 0
        while True:
            ids = self.call("ContactCard/query", {"position": position, "limit": self.max_get})["ids"]
            if not ids: return
            yield from self.call("ContactCard/get", {"ids": ids, "properties": ["id", "uid", "name", "emails", "addressBookIds"]})["list"]
            position += len(ids)

    def save(self, create, update, destroy):
        """Apply the changes in calls no larger than the server takes."""
        changes = ([("create", k, v) for k, v in create.items()] + [("update", k, v) for k, v in update.items()]
                   + [("destroy", k, None) for k in destroy])
        refused = {}
        for start in range(0, len(changes), self.max_set):
            part = changes[start:start + self.max_set]
            result = self.call("ContactCard/set", {
                "create": {k: v for op, k, v in part if op == "create"},
                "update": {k: v for op, k, v in part if op == "update"},
                "destroy": [k for op, k, _ in part if op == "destroy"]})
            for key in ("notCreated", "notUpdated", "notDestroyed"): refused.update(result.get(key) or {})
        if refused: sys.exit(f"not saved: {json.dumps(refused)}")

def card(user, book):
    parts = [{"kind": kind, "value": user[key]} for key, kind in (("firstName", "given"), ("lastName", "surname")) if user.get(key)]
    name = {"full": user.get("displayName") or user["id"], **({"components": parts} if parts else {})}
    return {"@type": "Card", "version": "1.0", "kind": "individual", "uid": CARD + user["id"],
            "addressBookIds": {book: True}, "name": name, "emails": {"work": {"address": user["email"]}}}

def up_to_date(have, want):
    def seen(c):
        name = c.get("name") or {}
        return (name.get("full"), [(p.get("kind"), p.get("value")) for p in name.get("components") or []],
                [e.get("address") for e in (c.get("emails") or {}).values()], sorted(c.get("addressBookIds") or {}))
    return seen(have) == seen(want)

def changes(members, cards, book):
    """What to create, update and destroy so the book has one current card per member."""
    wanted = {CARD + u["id"]: card(u, book) for u in members}
    create, update, destroy = {}, {}, []
    for have in cards:
        uid = str(have.get("uid", ""))
        if not uid.startswith(CARD): continue                      # not ours: never touched
        want = wanted.pop(uid, None)
        if want is None: destroy.append(have["id"])                # left the team (or a second card)
        elif not up_to_date(have, want):
            update[have["id"]] = {k: want[k] for k in ("name", "emails", "addressBookIds", "kind")}
    for n, want in enumerate(wanted.values()): create[f"c{n}"] = want
    return create, update, destroy

def main():
    env = read_env()
    if not env.get("DIRECTORY_SYNC_PASSWORD"): sys.exit("DIRECTORY_SYNC_PASSWORD is empty: run scripts/gen-secrets.sh")
    team, groups = directory(env)
    # Every member (the sync account too: this creates it) and every group address.
    ask_stalwart(sorted({u["email"] for u in team["users"] if u.get("email")})
                 + [a for a in (attribute(g, "mail") for g in groups) if a])
    owner = attribute(team, "mail")
    if not owner: sys.exit(f"the group {team['displayName']} has no mail address: run scripts/seed-lldap.py")
    book = AddressBook(f"https://stalwart.{env['BASE_DOMAIN']}", ACCOUNT, env["DIRECTORY_SYNC_PASSWORD"], owner)
    members = [u for u in team["users"] if u.get("email") and u["id"] != ACCOUNT]
    create, update, destroy = changes(members, book.cards(), book.book)
    book.save(create, update, destroy)
    print(f"team address book ({owner}): {len(create)} added, {len(update)} updated, {len(destroy)} removed")

if __name__ == "__main__":
    main()
