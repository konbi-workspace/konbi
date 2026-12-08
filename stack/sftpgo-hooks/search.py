"""Drive's search by name across all of one person's Drive (drive_service.py:
GET /drive/search?q=).

Nothing is indexed: SFTPGo's data, mounted read-only, is walked on each question, nearest
folders first, for a few seconds at most. Searched are the person's own files and the shared
folders attached to their SFTPGo user, where their permissions let them list. Not searched:
network folders (another server holds them), links, and the trash."""
import os, posixpath, time, unicodedata, urllib.parse
from collections import deque
import connect, hooks

TRASH = ".konbi-trash"                 # the Drive plugin's, at the top of a person's own files
MOST = 200                             # results
SECONDS = 4.0
LOCAL = 0                              # SFTPGo's filesystem provider for a folder on its disk

class Error(Exception):
    def __init__(self, status, code): super().__init__(code); self.status, self.code = status, code

SYNC_MARKERS = (".stfolder", ".stignore", ".stversions")
def sync_marker(name): return name in SYNC_MARKERS or (name.startswith(".syncthing.") or name.startswith("~syncthing~")) and name.endswith(".tmp")   # Syncthing's own files (Drive SPEC F33)

def fold(text): return unicodedata.normalize("NFC", str(text)).casefold()

def words(q):
    q = str(q or "").strip()
    if not 2 <= len(q) <= 100 or any(ord(c) < 32 for c in q): raise Error(400, "bad query")
    return fold(q).split()

def may_list(permissions, path):
    """SFTPGo's rule: the permissions of the nearest folder up that has its own."""
    while True:
        if path in permissions: return "*" in permissions[path] or "list" in permissions[path]
        if path == "/": return False
        path = posixpath.dirname(path)

def under(path, top): return path == top or path.startswith(top.rstrip("/") + "/")

def roots(user):
    """[(Drive path, folder on disk)] to walk, and the Drive paths of every attached folder."""
    data = os.path.realpath(os.path.dirname(hooks.HOME_ROOT))
    wanted = [("/", user.get("home_dir"), (user.get("filesystem") or {}).get("provider", LOCAL))]
    mounts = set()
    for f in user.get("virtual_folders") or []:
        mounts.add(f["virtual_path"])
        wanted.append((f["virtual_path"], f.get("mapped_path"), (f.get("filesystem") or {}).get("provider", LOCAL)))
    # Only what lies in SFTPGo's own data: nothing else of this container is anyone's Drive.
    return [(v, d) for v, d, provider in wanted if provider == LOCAL and d and under(os.path.realpath(d), data)], mounts

def walk(user, want, most=MOST, seconds=SECONDS, clock=time.monotonic):
    """({path, name, dir, size, modified} of what matches every word, whether more was left)."""
    found, until = [], clock() + seconds
    permissions = user.get("permissions") or {}
    tops, mounts = roots(user)
    queue = deque(tops)
    while queue:
        if clock() > until: return found, True
        vpath, folder = queue.popleft()
        if not may_list(permissions, vpath): continue
        try:
            with os.scandir(folder) as it: entries = sorted(it, key=lambda e: e.name)
        except OSError: continue
        for e in entries:
            path = posixpath.join(vpath, e.name)
            if path == "/" + TRASH or path in mounts or e.is_symlink() or sync_marker(e.name): continue    # a mounted folder hides what lies at its path
            try:
                e.name.encode("utf-8")
                is_dir = e.is_dir(follow_symlinks=False)
                if all(w in fold(e.name) for w in want):
                    if len(found) >= most: return found, True
                    st = e.stat(follow_symlinks=False)
                    found.append({"path": path, "name": e.name, "dir": is_dir, "size": 0 if is_dir else st.st_size, "modified": int(st.st_mtime * 1000)})
            except (OSError, UnicodeError): continue
            if is_dir: queue.append((path, e.path))
    return found, False

def shared_matches(user, want):
    """The attached folders themselves, by their name."""
    out = []
    for f in user.get("virtual_folders") or []:
        name = posixpath.basename(f["virtual_path"])
        if all(w in fold(name) for w in want): out.append({"path": f["virtual_path"], "name": name, "dir": True, "size": 0, "modified": 0})
    return out

def search(uid, q):
    want = words(q)
    status, user = connect.sftpgo("GET", f"/api/v2/users/{urllib.parse.quote(uid)}")
    if status == 404: return {"results": [], "more": False}
    if status != 200: raise Error(502, "upstream")
    found, more = walk(user, want)
    found = shared_matches(user, want) + found
    return {"results": found[:MOST], "more": more or len(found) > MOST}
