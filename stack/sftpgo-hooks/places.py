"""Where each person keeps the shared folders in their Drive (wiki decision 58).

A shared folder (a group's) first appears at the top of Drive. SFTPGo shows it to each
person at a path set on that person's SFTPGo user, so it can sit in one of their own
folders instead, without any file moving or anyone's access changing: the others still see
it where they keep it. SFTPGo itself refuses to move such a folder, or a folder of one's
own that holds one; move() does both, for the Drive plugin (POST /drive/move, served by
drive_service.py). The choice is kept in PLACES_STATE, as the folder each one sits in."""
import brand
import json, os, posixpath, threading, urllib.parse
import hooks

STATE = os.environ.get("PLACES_STATE", "/state/shared-places.json")
lock = threading.RLock()      # held while someone's shared folders are rewritten

class Error(Exception):
    def __init__(self, status, code): super().__init__(code); self.status, self.code = status, code

def load():
    """{uid: {group: the folder it sits in}}; folders at the top aren't listed."""
    try:
        with open(STATE, encoding="utf-8") as f: return json.load(f)
    except FileNotFoundError: return {}

def _write(state):
    with open(STATE + ".tmp", "w", encoding="utf-8") as f: json.dump(state, f, ensure_ascii=False)
    os.replace(STATE + ".tmp", STATE)

def save(uid, parents):
    """Remember {group: folder it sits in} for uid ("/" is the top)."""
    with lock:
        state = load(); mine = state.get(uid, {})
        for group, parent in parents.items():
            if parent == "/": mine.pop(group, None)
            else: mine[group] = parent
        if mine: state[uid] = mine
        else: state.pop(uid, None)
        _write(state)

def normal(vpath):
    """A Drive path as the person sees it, cleaned: "/a/b". None for nonsense."""
    if not isinstance(vpath, str) or not vpath or len(vpath) > 1000 or "\x00" in vpath: return None
    parts = [p for p in vpath.split("/") if p]
    if any(p in (".", "..") for p in parts): return None
    return "/" + "/".join(parts)

def within(path, root):
    return path == root or path.startswith(root.rstrip("/") + "/")

def own_folder(uid, vpath):
    """Whether this is a directory in the person's own files, reached without a link. SFTPGo's
    data is mounted read-only, at the paths SFTPGo uses."""
    home = f"{hooks.HOME_ROOT}/{uid}"
    rel = vpath.strip("/")
    path = posixpath.join(home, rel) if rel else home
    if os.path.realpath(path) != posixpath.join(os.path.realpath(home), rel).rstrip("/"): return False
    return os.path.isdir(path)

SHARE = "@share:"          # a received share's key here; a group's is its name (a group's never starts with "@")

def folder_of(key):
    """The SFTPGo folder behind a shared folder's key."""
    return f"share-{key[len(SHARE):]}" if key.startswith(SHARE) else f"group-{key}"

def where(uid, key, name, state=None):
    """The Drive path of a shared folder for this person; `name` is how it is called."""
    parent = (load() if state is None else state).get(uid, {}).get(key)
    if parent:
        path = f"{parent}/{name}"
        # Something of their own made at that path meanwhile stays in sight: the shared
        # folder goes back to the top.
        if not os.path.lexists(f"{hooks.HOME_ROOT}/{uid}{path}"): return path
    return f"/{name}"

def entries(uid, groups, taken=(), shares=()):
    """SFTPGo's virtual_folders for these groups' shared folders, and the `shares` given to this person
    ({id, name, right}, shares.py). `taken`: paths of the person's other folders (network folders,
    mounts.py): two at one path, SFTPGo refuses."""
    import shares as given
    state = load(); used = {t.lower() for t in taken}; out = []
    items = [(g, g, ["*"], -1) for g in groups] + [(SHARE + s["id"], s["name"], given.PERMS[s["right"]], 0) for s in shares]
    for key, name, perms, quota in items:
        path, n = where(uid, key, name, state), 2
        if path.lower() in used:
            path = f"/{name} ({n})"
            while path.lower() in used: path, n = f"/{name} ({n + 1})", n + 1
        used.add(path.lower())
        out.append({"name": folder_of(key), "virtual_path": path, "quota_size": quota, "quota_files": quota, "_perms": perms})
    return out

def kind_of(name):
    """The key of an SFTPGo folder name, if it is a shared folder: a group's name, or a share's key."""
    if name.startswith("group-"): return name[6:]
    if name.startswith("share-"): return SHARE + name[6:]
    return None

def mounted(user):
    """{Drive path: key} of the shared folders (a group's, or one given by a person) an SFTPGo user has now."""
    return {f["virtual_path"]: kind_of(f["name"]) for f in user.get("virtual_folders") or [] if kind_of(f["name"])}

def apply(user, groups, shares=()):
    """Give this SFTPGo user the shared folders of these groups and the shares given to them, each
    where they keep it. `user` is the object as read from SFTPGo; its other settings stay. Returns the status."""
    import connect
    others = [f for f in user.get("virtual_folders") or [] if not kind_of(f["name"])]
    new = entries(user["username"], groups, [f["virtual_path"] for f in others], shares)
    gone = set(mounted(user))
    perms = {k: v for k, v in (user.get("permissions") or {}).items() if k == "/" or k not in gone}
    perms.update({f["virtual_path"]: f["_perms"] for f in new})
    new = [{k: v for k, v in f.items() if k != "_perms"} for f in new]
    status, _ = connect.sftpgo("PUT", f"/api/v2/users/{urllib.parse.quote(user['username'])}",
                               {**user, "virtual_folders": others + new, "permissions": perms})
    return status

def _user(uid):
    import connect
    status, user = connect.sftpgo("GET", f"/api/v2/users/{urllib.parse.quote(uid)}")
    if status != 200: raise Error(404 if status == 404 else 502, "no drive" if status == 404 else "upstream")
    return user

def shared(uid):
    """My shared folders and where they are: [{name, path}]. A folder given by a person also says
    which share it is: {id}."""
    out = []
    for path, key in mounted(_user(uid)).items():
        out.append({"name": key, "path": path} if not key.startswith(SHARE) else {"name": posixpath.basename(path), "path": path, "id": key[len(SHARE):]})
    return sorted(out, key=lambda s: s["path"])

def _given(uid, keys):
    """(groups, shares) for apply(): the shared folders of these keys, as the person has them now."""
    import shares as given
    info = hooks.lookup(uid)
    wanted = [s for s in given.received(uid, info[3] if info and info[2] else [])]
    return [k for k in keys if not k.startswith(SHARE)], [s for s in wanted if SHARE + s["id"] in keys]

def move(uid, src, dst):
    """The moves SFTPGo refuses: a shared folder (into a folder of one's own, or back to the
    top), or a folder of one's own that holds some. Any other move: Error "not shared"."""
    import connect
    src, dst = normal(src), normal(dst)
    if not src or not dst or "/" in (src, dst) or within(dst, src): raise Error(400, "bad path")
    with lock:
        user = _user(uid); have = mounted(user); keys = list(have.values())
        held = {p: g for p, g in have.items() if within(p, src)}
        if not held: raise Error(409, "not shared")
        groups, given = _given(uid, keys)
        # The destination: a free name, in a folder of one's own (in a shared folder only
        # this person would see it, though the others see everything around it).
        if dst in have: raise Error(409, "exists")
        if any(within(dst, p) and p != src for p in have): raise Error(409, "inside shared")
        parent, name = posixpath.split(dst)
        if os.path.lexists(f"{hooks.HOME_ROOT}/{uid}{dst}") or any(within(p, dst) for p in have): raise Error(409, "exists")
        if not own_folder(uid, parent): raise Error(404, "not found")
        if src in have:
            key = have[src]
            called = next((s["name"] for s in given if SHARE + s["id"] == key), key)
            if name != called: raise Error(409, "keeps name")
            before = posixpath.dirname(src)
            save(uid, {key: parent})
            if apply(user, groups, given) != 200:
                save(uid, {key: before}); raise Error(502, "upstream")
            return
        # A folder of mine holding shared folders: take them out, move it, put them back.
        info = hooks.lookup(uid)
        api_key = connect.issue_key(uid, info[1] if info else "", name=f"{brand.NAME} drive")
        new = {g: posixpath.dirname(dst + p[len(src):]) for p, g in held.items()}
        try:
            if apply(user, [g for g in groups if g not in new], [s for s in given if SHARE + s["id"] not in new]) != 200: raise Error(502, "upstream")
            query = urllib.parse.urlencode({"path": src, "target": dst})
            status, _ = connect.sftpgo("POST", f"/api/v2/user/file-actions/move?{query}", key=api_key)
            if status != 200: raise Error(502, "upstream")
            save(uid, new)
        finally:
            apply(user, groups, given)          # where they are now saved: moved, or as before
