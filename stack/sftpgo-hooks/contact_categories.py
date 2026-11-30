"""A project's contacts as a category in Contacts (bulwark-projects SPEC, wiki decision 100):
in each member's own address book, the cards of the project's contacts carry a category
named after the project, and the category works as the mail tag does. Putting it on a card
adds that contact to the project; taking it off, or removing the contact in Projects, takes
the other away too. A renamed project renames the category; an archived one keeps it as it
is. Only cards that exist are changed: none is made or deleted.

To tell "just put on" from "just taken off", the state volume remembers which cards had the
category (contact-categories.json: {uid: {project id: {name, cards: {card id: address}}}}).
Every active project, each CONTACT_SECONDS and at once after its contacts change. The
address books are reached as the mail-sorter account, which may act for people
(mail_access.py). Nothing about the contacts is logged."""
import base64, json, os, threading, time, urllib.request
import mail_access, projects as pr

EVERY = int(os.environ.get("CONTACT_SECONDS") or os.environ.get("LINK_SECONDS") or "60")
JMAP = os.environ.get("JMAP_URL", "http://stalwart:8080")
CONTACTS = "urn:ietf:params:jmap:contacts"
BATCH = 200
_lock = threading.Lock()                          # one round at a time: the state and the lists are shared

# ── The rules (tested in tests/test_projects.py) ─────────────────────
def reconcile(cards, projects, known):
    """What to change so my cards and my projects agree. `cards`: {id: {keywords: set,
    emails: [address], name}}; `projects`: my active ones, [{id, name, contacts}]; `known`:
    {str(project id): {name, cards: {card id: address}}} as of last time. Returns (keywords to
    set: {card id: set}, contact changes: {project id: (to add, addresses to remove)}, the
    new `known` for these projects)."""
    keywords = {cid: set(c["keywords"]) for cid, c in cards.items()}
    changes, now = {}, {}
    for p in projects:
        key = str(p["id"])                        # as it comes back from the JSON file
        before = known.get(key) or {}
        old, had_it = before.get("name"), before.get("cards") or {}
        names = {p["name"], old or p["name"]}
        listed = {c["email"] for c in p["contacts"]}
        add, remove, mine = [], set(), {}
        for cid, card in cards.items():
            had = cid in had_it
            has = bool(names & card["keywords"])
            matched = [e for e in card["emails"] if e in listed]
            # A card whose address changed stays while the project keeps the old one.
            address = matched[0] if matched else had_it[cid] if had and had_it[cid] in listed else None
            if had and not has:                   # I took the category off: out of the project
                remove.update(e for e in [*card["emails"], had_it[cid]] if e in listed)
            elif address:                         # in the project: the category goes on
                keywords[cid] = keywords[cid] - names | {p["name"]}
                mine[cid] = address
            elif had:                             # taken out of the project: the category comes off
                keywords[cid] -= names
            elif has and card["emails"]:          # I put the category on: into the project
                first = card["emails"][0]
                if len(listed) + len(add) >= pr.MAX_CONTACTS: continue
                if first not in {c["email"] for c in add}: add.append({"email": first, "name": card["name"], "role": ""})
                keywords[cid] = keywords[cid] - names | {p["name"]}
                mine[cid] = first
        if add or remove: changes[p["id"]] = (add, remove)
        now[key] = {"name": p["name"], "cards": mine}
    return {cid: k for cid, k in keywords.items() if k != cards[cid]["keywords"]}, changes, now

def changed_contacts(contacts, add, remove):
    """A project's list with these addresses taken out and these people added."""
    kept = [c for c in contacts if c["email"] not in remove]
    return kept + [c for c in add if c["email"] not in {k["email"] for k in kept}]

def read_card(card):
    """What the rules look at, from a JSContact card."""
    name = card.get("name") or {}
    full = name.get("full") or " ".join(str(c.get("value") or "") for c in name.get("components") or [] if c.get("kind") in ("given", "surname"))
    emails = [str(e.get("address") or "").strip().lower() for e in (card.get("emails") or {}).values()]
    return {"keywords": {k for k, on in (card.get("keywords") or {}).items() if on}, "emails": [e for e in emails if e], "name": full.strip()}

# ── JMAP ────────────────────────────────────────────────────────────
class AddressBook:
    """uid's own contact cards."""
    def __init__(self, uid):
        self.auth = {"Authorization": "Basic " + base64.b64encode(f"{mail_access.sign_in(uid)}:{mail_access.PASSWORD}".encode()).decode()}
        self.account = self._send("/jmap/session")["primaryAccounts"][CONTACTS]

    def _send(self, path, body=None):
        data = json.dumps(body).encode() if body else None
        req = urllib.request.Request(JMAP + path, data=data, headers={**self.auth, **({"Content-Type": "application/json"} if data else {})})
        with urllib.request.urlopen(req, timeout=30) as r: return json.load(r)

    def _call(self, method, **args):
        body = {"using": ["urn:ietf:params:jmap:core", CONTACTS], "methodCalls": [[method, {"accountId": self.account, **args}, "0"]]}
        name, out, _ = self._send("/jmap/", body)["methodResponses"][0]
        if name == "error" or out.get("notUpdated"): raise RuntimeError(f"{method}: {out.get('type') or 'refused'}")
        return out

    def cards(self):
        ids = []
        while True:
            page = self._call("ContactCard/query", position=len(ids), limit=BATCH)["ids"]
            ids += page
            if len(page) < BATCH: break
        out = {}
        for at in range(0, len(ids), BATCH):
            for card in self._call("ContactCard/get", ids=ids[at:at + BATCH], properties=["id", "name", "emails", "keywords"])["list"]:
                out[card["id"]] = read_card(card)
        return out

    def set_keywords(self, changes):
        self._call("ContactCard/set", update={cid: {"keywords": {k: True for k in sorted(words)}} for cid, words in changes.items()})

# ── The round ───────────────────────────────────────────────────────
def _path(): return os.path.join(os.environ.get("STATE_DIR", "/state"), "contact-categories.json")

def _load():
    try:
        with open(_path()) as f: return json.load(f)
    except (OSError, ValueError): return {}

def _save(data):
    with open(_path() + ".tmp", "w") as f: json.dump(data, f)
    os.replace(_path() + ".tmp", _path())

def sync_user(uid, everything, state):
    """One person's address book and projects brought to agree; `state` is updated once
    both sides are saved."""
    mine = [p for p in everything if uid in p["members"]]
    known = {pid: v for pid, v in state.get(uid, {}).items() if pid in {str(p["id"]) for p in mine}}
    active = [p for p in mine if p["status"] == "active"]
    if not active: return
    book = AddressBook(uid)
    keywords, changes, now = reconcile(book.cards(), active, known)
    if changes:
        fresh = {p["id"]: p for p in pr.all_projects()}          # as it is now, not as the round began
        for p in active:
            if p["id"] in changes and p["id"] in fresh:
                contacts = changed_contacts(fresh[p["id"]]["contacts"], *changes[p["id"]])
                p["contacts"] = pr.set_contacts(fresh[p["id"]], contacts)["contacts"]    # the next person sees it
        print(f"contact categories: {uid} changed the contacts of {len(changes)} project(s)", flush=True)
    if keywords: book.set_keywords(keywords)
    state[uid] = known | now

def sync(only=None):
    """Every member of an active project, or only these people."""
    with _lock:
        everything = pr.all_projects()
        people = {u for p in everything if p["status"] == "active" for u in p["members"]} & set(mail_access.mail_users())
        state = _load()
        for uid in sorted(people if only is None else people & set(only)):
            try: sync_user(uid, everything, state)
            except Exception as e: print(f"contact categories: {uid}: {type(e).__name__}", flush=True)
            _save(state)

def soon(people):
    """Right after a project's contacts changed: don't wait for the next round."""
    if not mail_access.PASSWORD: return
    def run():
        try: sync(people)
        except Exception as e: print("contact categories:", type(e).__name__, flush=True)
    threading.Thread(target=run, daemon=True).start()

def loop():
    time.sleep(30)
    while True:
        try: sync()
        except Exception as e: print("contact categories:", str(e)[:200], flush=True)
        time.sleep(EVERY)
