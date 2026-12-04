"""Who finds whom in Contacts (.env DIRECTORY, README "Directory").

open (the default): everyone on the server is one team. The mail server answers directory
queries, and the team's shared address book holds a card per member of the team.

private: the mail server answers no directory queries, so a person sees their own account
and their groups. The members of a group that has an address get a card in that group's
book, which only they see. The groups that say what a person may use (mail, files, lldap_*)
and the team list nobody. Any other value counts as private.

Cards made here have the uid konbi-member-<uid>; only those are updated or removed, other
contacts stay. The books are written by the service account directory-sync, put in each
listed group for that and taken out of a group that lists nobody any more. Run every few
minutes by the Admin service (it holds the LLDAP administrator's password), and once by
scripts/sync-directory.py."""
import base64, json, os, smtplib, sys, threading, time, urllib.request

import brand
from admin_lldap import Lldap

STALWART = os.environ.get("STALWART_URL", "http://stalwart:8080").rstrip("/")
ACCOUNT = "directory-sync"
CARD = "konbi-member-"
SECONDS = int(os.environ.get("DIRECTORY_SECONDS", "60"))
PRIVATE = (os.environ.get("DIRECTORY") or "open") != "open"
USING = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:contacts"]
QUERY = "{ groups { id displayName users { id email displayName firstName lastName } attributes { name value } } }"
_lock = threading.Lock()
_members = None                       # the memberships of the last round, to see who left a group

def attribute(group, name):
    return next((a["value"][0] for a in group.get("attributes") or [] if a["name"] == name and a["value"]), None)

def access(group): return group["displayName"] in ("mail", "files") or group["displayName"].startswith("lldap_")

def listed(group, private):
    """Whether the group's book lists its members."""
    if access(group) or not attribute(group, "mail"): return False
    return (group["displayName"] == brand.TEAM) != private

def people(group):
    return [u for u in group["users"] if u.get("email") and u["id"] != ACCOUNT and "@service." not in u["email"]]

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
        if want is None: destroy.append(have["id"])                # not listed any more (or a second card)
        elif not up_to_date(have, want):
            update[have["id"]] = {k: want[k] for k in ("name", "emails", "addressBookIds", "kind")}
    for n, want in enumerate(wanted.values()): create[f"c{n}"] = want
    return create, update, destroy

class Jmap:
    def __init__(self, user, password):
        self.auth = "Basic " + base64.b64encode(f"{user}:{password}".encode()).decode()
        session = self.request("/jmap/session")
        core = session["capabilities"]["urn:ietf:params:jmap:core"]
        self.max_get, self.max_set = core.get("maxObjectsInGet", 500), core.get("maxObjectsInSet", 500)
        self.accounts = {a["name"].lower(): k for k, a in session["accounts"].items()}

    def request(self, path, body=None):
        req = urllib.request.Request(STALWART + path, data=None if body is None else json.dumps(body).encode(),
                                     headers={"Content-Type": "application/json", "Authorization": self.auth})
        with urllib.request.urlopen(req, timeout=30) as r: return json.load(r)

    def call(self, account, method, args):
        body = {"using": USING, "methodCalls": [[method, {"accountId": account, **args}, "0"]]}
        name, result, _ = self.request("/jmap/", body)["methodResponses"][0]
        if name == "error": raise RuntimeError(f"{method}: {json.dumps(result)}")
        return result

    def forget(self):
        """Make the mail server forget what it remembers of the directory (it otherwise keeps
        letting a person into the mailbox and books of a group they have left)."""
        body = {"using": ["urn:ietf:params:jmap:core", "urn:stalwart:jmap"],
                "methodCalls": [["x:Action/set", {"create": {"a": {"@type": "InvalidateCaches"}}}, "0"]]}
        name, result, _ = self.request("/jmap/", body)["methodResponses"][0]
        if name == "error" or result.get("notCreated"): raise RuntimeError(f"the mail server kept its caches: {json.dumps(result)[:200]}")

    def server(self, method, args):
        """One of the mail server's own objects (x:...)."""
        body = {"using": ["urn:ietf:params:jmap:core", "urn:stalwart:jmap"], "methodCalls": [[method, args, "0"]]}
        name, result, _ = self.request("/jmap/", body)["methodResponses"][0]
        if name == "error": raise RuntimeError(f"{method}: {json.dumps(result)[:200]}")
        return result

    def leave_all(self, keep):
        """Empty the groups the mail server still holds for everyone not in `keep` (the people
        the directory puts in a group with an address), those deleted or disabled too: given an empty list by the directory, it keeps the old one (v1.1.0), and with it
        their way into those groups' mail, books and calendars. Returns who had some."""
        ids, position = [], 0
        while True:
            page = self.server("x:Account/query", {"position": position, "limit": self.max_get})["ids"]
            if not page: break
            ids += page; position += len(page)
        stale = {}
        for i in range(0, len(ids), self.max_get):
            for a in self.server("x:Account/get", {"ids": ids[i:i + self.max_get]})["list"]:
                address = str(a.get("emailAddress", "")).lower()
                if address not in keep and a.get("memberGroupIds"): stale[a["id"]] = address
        if stale:
            result = self.server("x:Account/set", {"update": {i: {"memberGroupIds": {}} for i in stale}})
            if result.get("notUpdated"): raise RuntimeError(f"groups not emptied: {json.dumps(result['notUpdated'])[:200]}")
            self.forget()
        return sorted(stale.values())

    def book(self, account):
        books = self.call(account, "AddressBook/get", {})["list"]
        return next((b["id"] for b in books if b.get("isDefault")), None)

    def cards(self, account):
        """Every card, a page at a time (a book also holds the group's other contacts)."""
        position = 0
        while True:
            ids = self.call(account, "ContactCard/query", {"position": position, "limit": self.max_get})["ids"]
            if not ids: return
            yield from self.call(account, "ContactCard/get", {"ids": ids, "properties": ["id", "uid", "name", "emails", "addressBookIds"]})["list"]
            position += len(ids)

    def save(self, account, create, update, destroy):
        """Apply the changes in calls no larger than the server takes."""
        todo = ([("create", k, v) for k, v in create.items()] + [("update", k, v) for k, v in update.items()]
                + [("destroy", k, None) for k in destroy])
        refused = {}
        for start in range(0, len(todo), self.max_set):
            part = todo[start:start + self.max_set]
            result = self.call(account, "ContactCard/set", {
                "create": {k: v for op, k, v in part if op == "create"},
                "update": {k: v for op, k, v in part if op == "update"},
                "destroy": [k for op, k, _ in part if op == "destroy"]})
            for key in ("notCreated", "notUpdated", "notDestroyed"): refused.update(result.get(key) or {})
        if refused: raise RuntimeError(f"not saved: {json.dumps(refused)[:200]}")

def ask_stalwart(addresses):
    """Make the mail server look each address up: it creates or refreshes the account and its
    groups (nothing is sent)."""
    s = smtplib.SMTP(os.environ.get("STALWART_HOST", "stalwart"), 25, timeout=20)
    try:
        s.ehlo()
        for a in addresses:
            s.mail("<>"); code, _ = s.rcpt(a); s.rset()
            if code != 250: print(f"directory: the mail server refused {a} ({code})", flush=True)
    finally:
        s.quit()

def sync(lldap, password, ask=ask_stalwart, jmap=Jmap, private=PRIVATE):
    """One round. Returns what failed, as texts."""
    global _members
    with _lock:
        groups = lldap.gql(QUERY)["groups"]
        wanted = [g for g in groups if listed(g, private)]
        for g in wanted:
            if not any(u["id"] == ACCOUNT for u in g["users"]): lldap.add_to(ACCOUNT, g["id"])
        # Books to empty of our cards: groups that listed their members under the other setting.
        stale = [g for g in groups if g not in wanted and not access(g) and attribute(g, "mail") and any(u["id"] == ACCOUNT for u in g["users"])]
        books = wanted + stale
        own = [u["email"] for g in books for u in g["users"] if u["id"] == ACCOUNT]
        # Someone joined or left a group: the mail server must ask the directory again. After a start
        # nothing is known of before: that may have happened meanwhile.
        members = {(g["id"], u["id"]) for g in groups for u in g["users"]}
        if _members is None or _members != members:
            jmap(ACCOUNT, password).forget()
        _members = members
        ask(sorted({u["email"] for g in groups for u in g["users"] if u.get("email") and "@service." not in u["email"]}   # no mailbox
                   | {a for g in groups if (a := attribute(g, "mail"))} | set(own)))
        client = jmap(f"{ACCOUNT}", password)
        failed = []
        # People left in no group with an address: the mail server doesn't see that by itself.
        in_one = {u["email"].lower() for g in groups if attribute(g, "mail") for u in g["users"] if u.get("email")}
        try:
            # This account is in one itself: if the answer doesn't say so, don't go by it.
            if not any(u["id"] == ACCOUNT for g in groups if attribute(g, "mail") for u in g["users"]): raise RuntimeError("the directory's answer looks incomplete")
            for address in client.leave_all(in_one): print(f"directory {address}: in no group any more, taken out on the mail server", flush=True)
        except Exception as e:
            failed.append(f"leaving groups: {str(e)[:200]}")
        for g in books:
            address = attribute(g, "mail").lower()
            try:
                account = client.accounts.get(address)
                if not account: raise RuntimeError(f"{ACCOUNT} doesn't see {address} yet")
                book = client.book(account)
                if not book: raise RuntimeError(f"{address} has no default address book")
                members = people(g) if g in wanted else []
                create, update, destroy = changes(members, client.cards(account), book)
                client.save(account, create, update, destroy)
                # The team keeps its members; elsewhere the account leaves a group it has emptied.
                if g not in wanted and g["displayName"] != brand.TEAM: lldap.remove_from(ACCOUNT, g["id"])
                if create or update or destroy:
                    print(f"directory {address}: {len(create)} added, {len(update)} updated, {len(destroy)} removed", flush=True)
            except Exception as e:
                failed.append(f"{g['displayName']}: {str(e)[:200]}")
        return failed

def loop():
    password = os.environ.get("DIRECTORY_SYNC_PASSWORD")
    if not password: return
    lldap = Lldap()
    while True:
        try:
            for f in sync(lldap, password): print(f"directory: {f}", flush=True)
        except Exception as e: print(f"directory: {type(e).__name__}: {str(e)[:200]}", flush=True)
        time.sleep(SECONDS)

if __name__ == "__main__":
    failed = sync(Lldap(), os.environ["DIRECTORY_SYNC_PASSWORD"])
    for f in failed: print(f, file=sys.stderr)
    sys.exit(1 if failed else 0)
