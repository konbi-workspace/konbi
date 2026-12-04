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

def where(uid, group, state=None):
    """The Drive path of a shared folder for this person."""
    parent = (load() if state is None else state).get(uid, {}).get(group)
    if parent:
        path = f"{parent}/{group}"
        # Something of their own made at that path meanwhile stays in sight: the shared
        # folder goes back to the top.
        if not os.path.lexists(f"{hooks.HOME_ROOT}/{uid}{path}"): return path
    return f"/{group}"

def entries(uid, groups, taken=()):
    """SFTPGo's virtual_folders for these groups' shared folders. `taken`: paths of the
    person's other folders (network folders, mounts.py): two at one path, SFTPGo refuses."""
    state = load(); used = {t.lower() for t in taken}; out = []
    for g in groups:
        path, n = where(uid, g, state), 2
        if path.lower() in used:
            path = f"/{g} ({n})"
            while path.lower() in used: path, n = f"/{g} ({n + 1})", n + 1
        used.add(path.lower())
        out.append({"name": f"group-{g}", "virtual_path": path, "quota_size": -1, "quota_files": -1})
    return out

def mounted(user):
    """{Drive path: group} of the shared folders an SFTPGo user has now."""
    return {f["virtual_path"]: f["name"][6:] for f in user.get("virtual_folders") or [] if f["name"].startswith("group-")}

def apply(user, groups):
    """Give this SFTPGo user the shared folders of these groups, each where they keep it.
    `user` is the object as read from SFTPGo; its other settings stay. Returns the status."""
    import connect
    others = [f for f in user.get("virtual_folders") or [] if not f["name"].startswith("group-")]
    new = entries(user["username"], groups, [f["virtual_path"] for f in others])
    gone = set(mounted(user))
    perms = {k: v for k, v in (user.get("permissions") or {}).items() if k == "/" or k not in gone}
    perms.update({f["virtual_path"]: ["*"] for f in new})
    status, _ = connect.sftpgo("PUT", f"/api/v2/users/{urllib.parse.quote(user['username'])}",
                               {**user, "virtual_folders": others + new, "permissions": perms})
    return status

def _user(uid):
    import connect
    status, user = connect.sftpgo("GET", f"/api/v2/users/{urllib.parse.quote(uid)}")
    if status != 200: raise Error(404 if status == 404 else 502, "no drive" if status == 404 else "upstream")
    return user

def shared(uid):
    """My shared folders and where they are: [{name, path}]."""
    return sorted(({"name": g, "path": p} for p, g in mounted(_user(uid)).items()), key=lambda s: s["path"])

def move(uid, src, dst):
    """The moves SFTPGo refuses: a shared folder (into a folder of one's own, or back to the
    top), or a folder of one's own that holds some. Any other move: Error "not shared"."""
    import connect
    src, dst = normal(src), normal(dst)
    if not src or not dst or "/" in (src, dst) or within(dst, src): raise Error(400, "bad path")
    with lock:
        user = _user(uid); have = mounted(user); groups = list(have.values())
        held = {p: g for p, g in have.items() if within(p, src)}
        if not held: raise Error(409, "not shared")
        # The destination: a free name, in a folder of one's own (in a shared folder only
        # this person would see it, though the others see everything around it).
        if dst in have: raise Error(409, "exists")
        if any(within(dst, p) and p != src for p in have): raise Error(409, "inside shared")
        parent, name = posixpath.split(dst)
        if os.path.lexists(f"{hooks.HOME_ROOT}/{uid}{dst}") or any(within(p, dst) for p in have): raise Error(409, "exists")
        if not own_folder(uid, parent): raise Error(404, "not found")
        if src in have:
            group = have[src]
            if name != group: raise Error(409, "keeps name")
            before = posixpath.dirname(src)
            save(uid, {group: parent})
            if apply(user, groups) != 200:
                save(uid, {group: before}); raise Error(502, "upstream")
            return
        # A folder of mine holding shared folders: take them out, move it, put them back.
        info = hooks.lookup(uid)
        key = connect.issue_key(uid, info[1] if info else "", name=f"{brand.NAME} drive")
        new = {g: posixpath.dirname(dst + p[len(src):]) for p, g in held.items()}
        try:
            if apply(user, [g for g in groups if g not in new]) != 200: raise Error(502, "upstream")
            query = urllib.parse.urlencode({"path": src, "target": dst})
            status, _ = connect.sftpgo("POST", f"/api/v2/user/file-actions/move?{query}", key=key)
            if status != 200: raise Error(502, "upstream")
            save(uid, new)
        finally:
            apply(user, groups)          # where they are now saved: moved, or as before
