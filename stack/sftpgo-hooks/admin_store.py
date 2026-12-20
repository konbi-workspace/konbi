"""What the Admin service keeps on its own volume: the journal, the defaults, the invitation
links (only their hashes) and, per person, what is set up and what is chosen (quotas)."""
import hashlib, json, os, secrets, threading, time
import brand

DIR = os.environ.get("ADMIN_STATE_DIR", "/admin-state")
JOURNAL_KEEP = 500
# Everyone joins the team group (its folder, mailbox, books and album), except where people are
# kept apart (.env DIRECTORY=private): there it is given by hand.
TEAM_GROUPS = [] if os.environ.get("DIRECTORY") == "private" else [brand.TEAM]
DEFAULTS = {"groups": ["mail", "files", *TEAM_GROUPS], "total": 5, "inviteDays": 7}   # total: GB for mail, Drive and Photos together
_lock = threading.Lock()

def _path(name): return os.path.join(DIR, name)

def _load(name, default):
    try:
        with open(_path(name)) as f: return json.load(f)
    except (OSError, ValueError): return default

def _save(name, data):
    os.makedirs(DIR, exist_ok=True)
    tmp = _path(name) + ".tmp"
    with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f: json.dump(data, f)
    os.replace(tmp, _path(name))

# the journal: append only, written before the change it describes
def journal_add(who, kind, target, text):
    os.makedirs(DIR, exist_ok=True)
    line = json.dumps({"at": time.strftime("%Y-%m-%d %H:%M", time.gmtime()), "who": who, "kind": kind, "target": target, "text": text})
    with _lock, open(os.open(_path("journal.jsonl"), os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600), "a") as f: f.write(line + "\n")

def journal(limit=JOURNAL_KEEP):
    try:
        with open(_path("journal.jsonl")) as f: lines = f.readlines()[-limit:]
    except OSError: return []
    out = []
    for line in reversed(lines):
        try: out.append(json.loads(line))
        except ValueError: pass
    return out

def defaults():
    d = _load("defaults.json", {})
    return {**DEFAULTS, **{k: v for k, v in d.items() if k in DEFAULTS}}

def set_defaults(new):
    d = defaults()
    if isinstance(new.get("groups"), list): d["groups"] = [str(g) for g in new["groups"]][:20]
    if isinstance(new.get("total"), (int, float)) and 0.1 <= new["total"] <= 1000: d["total"] = new["total"]
    if isinstance(new.get("inviteDays"), int) and 1 <= new["inviteDays"] <= 30: d["inviteDays"] = new["inviteDays"]
    with _lock: _save("defaults.json", d)
    return d

def rename_group(old, new):
    """Follow a renamed (or, new None, a deleted) group in the defaults and in what a disabled
    person gets back."""
    def swap(groups): return [new if g == old else g for g in groups if g != old or new]
    with _lock:
        d = _load("defaults.json", {})
        _save("defaults.json", {**d, "groups": swap(d.get("groups", DEFAULTS["groups"]))})
        all_ = _load("people.json", {})
        for m in all_.values():
            if "groupsBefore" in m: m["groupsBefore"] = swap(m["groupsBefore"])
        _save("people.json", all_)

# per person: {"quota": {...}, "steps": {...}, "state": "invited|active|disabled", "groupsBefore": [...]}
def meta(uid): return _load("people.json", {}).get(uid, {})

def set_meta(uid, **changes):
    with _lock:
        all_ = _load("people.json", {})
        all_[uid] = {**all_.get(uid, {}), **changes}
        _save("people.json", all_)
        return all_[uid]

def drop_meta(uid):
    with _lock:
        all_ = _load("people.json", {}); all_.pop(uid, None); _save("people.json", all_)

# invitation links: only the hash is kept; one use; a person has one live link
def _hash(token): return hashlib.sha256(token.encode()).hexdigest()

def make_invite(uid, days):
    token = secrets.token_urlsafe(32)
    with _lock:
        inv = {h: v for h, v in _load("invites.json", {}).items() if v["uid"] != uid and v["until"] > time.time()}
        inv[_hash(token)] = {"uid": uid, "until": time.time() + days * 86400}
        _save("invites.json", inv)
    return token

def peek_invite(token):
    v = _load("invites.json", {}).get(_hash(token or ""))
    return v["uid"] if v and v["until"] > time.time() else None

def use_invite(token):
    with _lock:
        inv = _load("invites.json", {})
        v = inv.pop(_hash(token or ""), None)
        _save("invites.json", inv)
    return v["uid"] if v and v["until"] > time.time() else None
