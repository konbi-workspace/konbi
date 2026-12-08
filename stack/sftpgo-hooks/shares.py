"""Folders shared with people and groups of the directory (SPEC F34; wiki decision 205).

SFTPGo shares by link only. Here a person shares one of their own folders with LLDAP people
or groups, each with a right: read, or read and write; and "may share on", which lets that
person add people as well (never more than they have themselves, never the right to share on).

How: the folder stays where it is, in the owner's home. SFTPGo gets a folder "share-<id>" mapped
to that directory, and each person who gets it has it as a virtual folder in their Drive, at a
place of their own (places.py: they may move it into their folders, as a group's). Their right
is the permissions of that virtual path, so two people may have one folder with different
rights. Nothing is copied, and the files count against the owner's space.

A group is every member of the LLDAP group, now: joining one gives the folder, leaving
takes it away (hooks.sync_folders, every minute, and at sign-in). A folder is shared by
what it *is*, not by its name: the directory's device and inode are kept, and if the owner
moves or deletes the folder, or puts another at that path, sharing stops (it comes back if the
same folder returns to the path). Single files can't be shared: SFTPGo only mounts folders.

Which people a person may pick follows .env DIRECTORY (README "Directory"): open, everyone who
uses Drive and every team group; private, the people of their own groups and those groups.

State: SHARES_STATE (JSON), {id: {owner, path, name, dev, ino, made, people: {uid: grant},
groups: {group: grant}}} with grant = {right: "r"|"rw", share: bool, by: uid}."""
import json, os, posixpath, secrets, threading, time, urllib.parse
import hooks, places
from places import Error

STATE = os.environ.get("SHARES_STATE", "/state/shares.json")
PRIVATE = (os.environ.get("DIRECTORY") or "open") != "open"
MOST_SHARES, MOST_GRANTS = 200, 100
RIGHTS = {"r": 1, "rw": 2}
PERMS = {"r": ["list", "download"],
         "rw": ["list", "download", "upload", "overwrite", "delete", "rename", "create_dirs", "copy"]}
lock = places.lock                       # one lock: shares, shared folders and places change together

def load():
    try:
        with open(STATE, encoding="utf-8") as f: return json.load(f)
    except (FileNotFoundError, ValueError): return {}

def _write(state):
    with open(STATE + ".tmp", "w", encoding="utf-8") as f: json.dump(state, f, ensure_ascii=False)
    os.replace(STATE + ".tmp", STATE)

def folder_name(sid): return f"share-{sid}"

def _disk(owner, path):
    """The directory of the owner's own folder `path` on disk, or None: it must be a real folder
    in their home, reached through no link."""
    if not places.own_folder(owner, path) or path == "/": return None
    return posixpath.join(hooks.HOME_ROOT, owner, path.strip("/"))

def alive(share):
    """Whether the shared folder is still the one that was shared."""
    disk = _disk(share["owner"], share["path"])
    if not disk: return False
    try: st = os.stat(disk)
    except OSError: return False
    return (st.st_dev, st.st_ino) == (share.get("dev"), share.get("ino"))

def _grant(body, by):
    right = body.get("right")
    if right not in RIGHTS: raise Error(400, "bad right")
    return {"right": right, "share": body.get("share") is True, "by": by}

def _kind(body):
    kind, ident = body.get("type"), body.get("id")
    if kind not in ("user", "group") or not isinstance(ident, str) or not ident or len(ident) > 64: raise Error(400, "bad member")
    return ("people" if kind == "user" else "groups"), ident

def best(share, uid, groups):
    """The best right uid has on this share ("rw" over "r", None for none), and whether they may share on."""
    direct = share["people"].get(uid)
    got = [g for g in (direct, *(share["groups"].get(g) for g in groups)) if g]
    if not got: return None, False
    return max(got, key=lambda g: RIGHTS[g["right"]])["right"], bool(direct and direct["share"])

def received(uid, groups):
    """[{id, name, right}] the shares uid has been given, for places.entries: people and groups
    included, still the folder shared, never one's own."""
    out = []
    with lock:
        for sid, s in load().items():
            if s["owner"] == uid or not alive(s): continue
            right, _ = best(s, uid, groups)
            if right: out.append({"id": sid, "name": s["name"], "right": right})
    return sorted(out, key=lambda s: s["id"])

def ensure_folder(sid, share):
    """SFTPGo only mounts folders it has: make this one's if it is missing (or points elsewhere)."""
    import connect
    disk = _disk(share["owner"], share["path"])
    if not disk: return False
    name = urllib.parse.quote(folder_name(sid), safe="")
    code, have = connect.sftpgo("GET", f"/api/v2/folders/{name}")
    if code == 200 and (have or {}).get("mapped_path") == disk: return True
    if code == 200: connect.sftpgo("DELETE", f"/api/v2/folders/{name}")
    code, _ = connect.sftpgo("POST", "/api/v2/folders", {"name": folder_name(sid), "mapped_path": disk,
                                                         "description": f"Folder shared by {share['owner']}"})
    return code in (200, 201)

# ── who may be picked ────────────────────────────────────────────────
def directory():
    """([{id, name, groups}], [group names]) of everyone who uses Drive, and the team groups."""
    from ldap3 import Connection, SUBTREE
    people, groups = [], set()
    with Connection(hooks.server, hooks.BIND_DN, hooks.BIND_PW, auto_bind=True) as c:
        c.search(f"ou=people,{hooks.BASE_DN}", "(objectClass=person)", SUBTREE, attributes=["uid", "cn", "memberOf"], size_limit=2000)
        for e in c.entries:
            dns = [str(g) for g in (e.memberOf.values if "memberOf" in e else [])]
            if f"cn={hooks.FILES_GROUP},ou=groups,{hooks.BASE_DN}".lower() not in [d.lower() for d in dns]: continue
            team = hooks.team_groups(dns); groups.update(team)
            uid = str(e.uid)
            people.append({"id": uid, "name": str(e.cn) if "cn" in e and str(e.cn) else uid, "groups": team})
    return people, sorted(groups)

def candidates(uid, q):
    """What a person may pick, matching the words typed: [{type, id, name}], at most 20."""
    q = str(q or "").strip().lower()
    if len(q) > 64: return []
    people, groups = directory()
    mine = next((p["groups"] for p in people if p["id"] == uid), [])
    if PRIVATE:
        people = [p for p in people if set(p["groups"]) & set(mine)]
        groups = [g for g in groups if g in mine]
    out = [{"type": "group", "id": g, "name": g} for g in groups if q in g.lower()]
    out += [{"type": "user", "id": p["id"], "name": p["name"]} for p in people if p["id"] != uid and (q in p["id"].lower() or q in p["name"].lower())]
    return out[:20]

def _valid(uid, kind, ident, pickable):
    return any(c["type"] == ("user" if kind == "people" else "group") and c["id"] == ident for c in pickable)

# ── listing ──────────────────────────────────────────────────────────
def _names(ids):
    people, _ = directory()
    names = {p["id"]: p["name"] for p in people}
    return {i: names.get(i, i) for i in ids}

def _members(share, names):
    out = [{"type": "user", "id": u, "name": names.get(u, u), **g} for u, g in sorted(share["people"].items())]
    return out + [{"type": "group", "id": n, "name": n, **g} for n, g in sorted(share["groups"].items())]

def listing(uid):
    """{owned: [...], received: [...]}: what I share, and what is shared with me."""
    info = hooks.lookup(uid)
    mine = info[3] if info and info[2] else []
    owned, got = [], []
    with lock: state = load()
    names = _names({s["owner"] for s in state.values()} | {u for s in state.values() for u in s["people"]})
    for sid, s in sorted(state.items(), key=lambda kv: kv[1]["made"]):
        if s["owner"] == uid:
            owned.append({"id": sid, "path": s["path"], "name": s["name"], "lost": not alive(s), "members": _members(s, names)})
            continue
        right, share_on = best(s, uid, mine)
        if not right: continue
        row = {"id": sid, "name": s["name"], "owner": s["owner"], "ownerName": names.get(s["owner"], s["owner"]), "right": right,
               "share": share_on, "direct": uid in s["people"], "lost": not alive(s)}
        if share_on: row["members"] = [m for m in _members(s, names) if m["by"] == uid]
        got.append(row)
    return {"owned": owned, "received": got}

# ── changes ──────────────────────────────────────────────────────────
def _sync(uids, groups=()):
    """Bring these people's (and these groups' members') shared folders in line, now."""
    people, _ = directory()
    who = set(uids) | {p["id"] for p in people if set(p["groups"]) & set(groups)}
    if who: hooks.sync_folders(only=who)

def _may_grant(share, actor, grant):
    """Whether `actor` may give `grant`: the owner anything; one who may share on, no more than their own right."""
    if actor == share["owner"]: return True
    info = hooks.lookup(actor)
    right, share_on = best(share, actor, info[3] if info and info[2] else [])
    return bool(share_on) and RIGHTS[grant["right"]] <= RIGHTS[right] and not grant["share"]

def share(uid, path, members):
    """Share one of my folders with these people or groups (or add to what it already has).
    `members`: [{type: user|group, id, right: r|rw, share?: bool}]. Returns the share's id."""
    path = places.normal(path)
    if not path or path == "/" or not isinstance(members, list) or not 0 < len(members) <= MOST_GRANTS: raise Error(400, "bad request")
    if not places.own_folder(uid, path): raise Error(404, "not found")
    info = hooks.lookup(uid)
    if not info or not info[2]: raise Error(403, "forbidden")
    with lock:
        state = load()
        found = next((sid for sid, s in state.items() if s["owner"] == uid and s["path"] == path), None)
        if not found:
            if sum(s["owner"] == uid for s in state.values()) >= MOST_SHARES: raise Error(409, "too many")
            disk = _disk(uid, path)
            if not disk: raise Error(404, "not found")
            st = os.stat(disk)
            found = secrets.token_hex(6)
            state[found] = {"owner": uid, "path": path, "name": posixpath.basename(path), "dev": st.st_dev, "ino": st.st_ino,
                            "made": int(time.time()), "people": {}, "groups": {}}
        s = state[found]
        added = _apply(s, uid, members)
        if not ensure_folder(found, s): raise Error(502, "upstream")
        _write(state)
    _sync(added[0], added[1])
    return found

def add(uid, sid, members):
    """Add people or groups to a share, or change their right: the owner, or one allowed to share on."""
    if not isinstance(members, list) or not 0 < len(members) <= MOST_GRANTS: raise Error(400, "bad request")
    with lock:
        state = load(); s = state.get(sid)
        info = hooks.lookup(uid)
        if not s or not info or not info[2] or (s["owner"] != uid and not best(s, uid, info[3])[1]): raise Error(404, "not found")
        added = _apply(s, uid, members)
        if not alive(s) or not ensure_folder(sid, s): raise Error(409 if not alive(s) else 502, "lost" if not alive(s) else "upstream")
        _write(state)
    _sync(*added)
    return sid

def _apply(s, actor, members):
    """Put the grants into the share. Returns (people, groups) that were touched."""
    pickable = _all_for(actor)
    people, groups = set(), set()
    for body in members:
        if not isinstance(body, dict): raise Error(400, "bad member")
        kind, ident = _kind(body)
        grant = _grant(body, actor)
        if kind == "people" and ident == s["owner"]: raise Error(400, "bad member")
        if not _valid(actor, kind, ident, pickable) and ident not in s[kind]: raise Error(404, "no such person")
        old = s[kind].get(ident)
        if old and actor != s["owner"] and old["by"] != actor: raise Error(403, "forbidden")
        if not _may_grant(s, actor, grant): raise Error(403, "forbidden")
        if actor != s["owner"]: grant["share"] = False
        s[kind][ident] = grant
        (people if kind == "people" else groups).add(ident)
    if len(s["people"]) + len(s["groups"]) > MOST_GRANTS: raise Error(409, "too many")
    return people, groups

def _all_for(actor):
    """Everyone `actor` may pick, whatever they typed (candidates, without the limit)."""
    people, groups = directory()
    mine = next((p["groups"] for p in people if p["id"] == actor), [])
    if PRIVATE:
        people = [p for p in people if set(p["groups"]) & set(mine)]; groups = [g for g in groups if g in mine]
    return [{"type": "user", "id": p["id"]} for p in people if p["id"] != actor] + [{"type": "group", "id": g} for g in groups]

def unshare(uid, sid, member=None):
    """Stop sharing a folder (the owner, no `member`), or take one person or group away
    ("user:<id>", "group:<name>"): the owner any, one who may share on those they added, anyone themselves."""
    with lock:
        state = load(); s = state.get(sid)
        if not s: raise Error(404, "not found")
        touched = ([], [])
        if member is None:
            if s["owner"] != uid: raise Error(403, "forbidden")
            touched = (list(s["people"]), list(s["groups"])); del state[sid]
        else:
            kind, _, ident = str(member).partition(":")
            kind = {"user": "people", "group": "groups"}.get(kind)
            if not kind or ident not in s[kind]: raise Error(404, "not found")
            own = kind == "people" and ident == uid
            if not own and uid != s["owner"] and s[kind][ident]["by"] != uid: raise Error(403, "forbidden")
            if not own and uid != s["owner"]:
                info = hooks.lookup(uid)
                if not best(s, uid, info[3] if info and info[2] else [])[1]: raise Error(403, "forbidden")
            del s[kind][ident]
            touched = ([ident], []) if kind == "people" else ([], [ident])
        _write(state)
        if member is None: _drop_folder(sid)
    _sync(*touched)

def _drop_folder(sid):
    import connect
    connect.sftpgo("DELETE", f"/api/v2/folders/{urllib.parse.quote(folder_name(sid), safe='')}")

def refresh():
    """Every minute (hooks.sync_folders): make sure each live share has its SFTPGo folder."""
    with lock:
        for sid, s in load().items():
            if alive(s): ensure_folder(sid, s)
