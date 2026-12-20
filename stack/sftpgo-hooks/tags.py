"""Drive's tags (SPEC F42; wiki page Tags): coloured labels on files and folders, one's own or a
group's, served by drive_service.py under /drive/tags.

A tag gathers, it never gives access. A tagged item is remembered by where it is on disk (under
SFTPGo's data, mounted read-only here) with its device, inode, size and date. Each person is
shown only the items that are at a path of their own Drive which they may list: their home and
their shared folders, not network folders, not the trash.

Following a file, when a tag's list is read: at the recorded path with the same inode, fine;
else found elsewhere by its inode (with the same name, or size and date), the link follows;
else something of the same kind at the recorded path (saved by replacing the file), the link
takes it; else it is missing, hidden, and forgotten after 30 days. The hourly sweep does the
same for every link. Neither names nor paths are logged."""
import contextlib, os, posixpath, re, secrets, sqlite3, stat, threading, time, urllib.parse
import hooks, places, search
from places import Error

DB = os.environ.get("TAGS_DB", "/state/tags.db")
MOST_TAGS, MOST_PER_ITEM, MOST_ITEMS, MOST_AT_ONCE = 200, 20, 5000, 500
GONE = 30 * 86400
WALK_SECONDS = 10.0
SWEEP_SECONDS = 3600
COLOR = re.compile(r"^#[0-9a-f]{6}$")
lock = threading.RLock()

SCHEMA = """
CREATE TABLE IF NOT EXISTS tags(id TEXT PRIMARY KEY, owner_kind TEXT NOT NULL, owner TEXT NOT NULL, name TEXT NOT NULL,
  folded TEXT NOT NULL, color TEXT NOT NULL, made INTEGER NOT NULL, made_by TEXT NOT NULL, UNIQUE(owner_kind, owner, folded));
CREATE TABLE IF NOT EXISTS links(tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE, app TEXT NOT NULL DEFAULT 'drive',
  path TEXT NOT NULL, dir INTEGER NOT NULL, dev INTEGER, ino INTEGER, size INTEGER, mtime INTEGER, made INTEGER NOT NULL,
  made_by TEXT NOT NULL, missing_since INTEGER, PRIMARY KEY(tag_id, app, path));
"""

@contextlib.contextmanager
def db():
    """One change or one read at a time, committed at the end."""
    with lock:
        con = sqlite3.connect(DB, timeout=30)
        try:
            con.row_factory = sqlite3.Row
            con.execute("PRAGMA foreign_keys = ON")
            con.executescript(SCHEMA)
            with con: yield con
        finally:
            con.close()

# ── places: a person's paths and the disk's ──────────────────────────

def data_root(): return os.path.realpath(os.path.dirname(hooks.HOME_ROOT))

class Who:
    """A person: their name, their groups, and what of the disk is at which path of their Drive."""
    def __init__(self, uid, groups, user):
        self.uid, self.groups = uid, list(groups)
        self.permissions = user.get("permissions") or {}
        tops, self.mounts = search.roots(user)
        self.tops = [(v, os.path.realpath(d)) for v, d in tops]

    def mount_of(self, vpath):
        return max((m for m in self.mounts if search.under(vpath, m)), key=len, default="/")

    def disk(self, vpath):
        """(where it is under the data root, its stat) of an item of theirs that exists, or Error."""
        vpath = places.normal(vpath)
        if not vpath or vpath == "/": raise Error(400, "bad path")
        if not search.may_list(self.permissions, posixpath.dirname(vpath)): raise Error(404, "not found")
        mount = self.mount_of(vpath)
        folder = next((d for v, d in self.tops if v == mount), None)
        if folder is None: raise Error(409, "not taggable")               # a network folder
        rel = posixpath.relpath(vpath, mount)
        full = folder if rel == "." else posixpath.join(folder, rel)
        if os.path.realpath(full) != full: raise Error(404, "not found")   # reached through a link
        try: st = os.lstat(full)
        except OSError: raise Error(404, "not found") from None
        return posixpath.relpath(full, data_root()), st

    def seen_at(self, path):
        """Their Drive path of what is at `path` on disk, or None: not theirs to see."""
        if search.TRASH in path.split("/"): return None
        full = posixpath.join(data_root(), path)
        for mount, folder in self.tops:
            if not search.under(full, folder): continue
            rel = posixpath.relpath(full, folder)
            vpath = mount if rel == "." else posixpath.join(mount, rel)
            if vpath == "/" or self.mount_of(vpath) != mount: continue     # hidden by a folder mounted there
            if search.may_list(self.permissions, posixpath.dirname(vpath)): return vpath
        return None

def who(uid, groups):
    import connect
    status, user = connect.sftpgo("GET", f"/api/v2/users/{urllib.parse.quote(uid)}")
    if status != 200: raise Error(404 if status == 404 else 502, "no drive" if status == 404 else "upstream")
    return Who(uid, groups, user)

# ── tags ─────────────────────────────────────────────────────────────

def mine(con, person):
    marks = ",".join("?" * len(person.groups)) or "NULL"
    return con.execute(f"SELECT * FROM tags WHERE (owner_kind='user' AND owner=?) OR (owner_kind='group' AND owner IN ({marks})) ORDER BY owner_kind DESC, owner, folded",
                       (person.uid, *person.groups)).fetchall()

def tag_of(con, person, ident):
    found = next((t for t in mine(con, person) if t["id"] == ident), None)
    if not found: raise Error(404, "no tag")
    return found

def _name(value):
    name = " ".join(str(value or "").split())
    if not 1 <= len(name) <= 40 or any(ord(c) < 32 for c in name): raise Error(400, "bad name")
    return name

def _color(value):
    if not isinstance(value, str) or not COLOR.match(value): raise Error(400, "bad color")
    return value

def listing(person):
    """My tags and my groups', each with how many of its items I can see."""
    with db() as con:
        out = []
        for t in mine(con, person):
            paths = con.execute("SELECT path FROM links WHERE tag_id=? AND missing_since IS NULL", (t["id"],))
            count = sum(1 for row in paths if person.seen_at(row["path"]) and os.path.lexists(posixpath.join(data_root(), row["path"])))
            out.append({"id": t["id"], "name": t["name"], "color": t["color"], "group": t["owner"] if t["owner_kind"] == "group" else None, "count": count})
    return {"tags": out, "groups": person.groups}

def create(person, body):
    name, color, group = _name(body.get("name")), _color(body.get("color")), body.get("group")
    if group is not None and group not in person.groups: raise Error(403, "not your group")
    kind, owner = ("group", group) if group is not None else ("user", person.uid)
    ident = secrets.token_hex(6)
    with db() as con:
        if con.execute("SELECT COUNT(*) FROM tags WHERE owner_kind=? AND owner=?", (kind, owner)).fetchone()[0] >= MOST_TAGS: raise Error(409, "too many")
        try: con.execute("INSERT INTO tags VALUES(?,?,?,?,?,?,?,?)", (ident, kind, owner, name, search.fold(name), color, int(time.time()), person.uid))
        except sqlite3.IntegrityError: raise Error(409, "exists") from None
    return {"id": ident}

def change(person, ident, body):
    with db() as con:
        t = tag_of(con, person, ident)
        name = _name(body["name"]) if "name" in body else t["name"]
        color = _color(body["color"]) if "color" in body else t["color"]
        try: con.execute("UPDATE tags SET name=?, folded=?, color=? WHERE id=?", (name, search.fold(name), color, ident))
        except sqlite3.IntegrityError: raise Error(409, "exists") from None
    return {"ok": True}

def delete(person, ident):
    """The tag goes, never the files."""
    with db() as con:
        tag_of(con, person, ident)
        con.execute("DELETE FROM tags WHERE id=?", (ident,))
    return {"ok": True}

# ── what carries them ────────────────────────────────────────────────

def _list(value, most):
    if value is None: return []
    if not isinstance(value, list) or len(value) > most or not all(isinstance(v, str) for v in value): raise Error(400, "bad request")
    return value

def apply(person, body):
    paths = _list(body.get("paths"), MOST_AT_ONCE)
    add, remove = _list(body.get("add"), MOST_PER_ITEM), _list(body.get("remove"), MOST_TAGS)
    items = [person.disk(p) for p in paths]                       # all of them first: nothing is half done
    with db() as con:
        adding = [tag_of(con, person, ident) for ident in add]
        for ident in remove: tag_of(con, person, ident)
        for path, st in items:
            for ident in remove: con.execute("DELETE FROM links WHERE tag_id=? AND path=?", (ident, path))
            for t in adding:
                con.execute("INSERT OR REPLACE INTO links VALUES(?,'drive',?,?,?,?,?,?,?,?,NULL)",
                            (t["id"], path, int(stat.S_ISDIR(st.st_mode)), st.st_dev, st.st_ino, st.st_size, int(st.st_mtime), int(time.time()), person.uid))
                on_item = con.execute("SELECT COUNT(*) FROM links JOIN tags ON id=tag_id WHERE path=? AND owner_kind=? AND owner=?", (path, t["owner_kind"], t["owner"])).fetchone()[0]
                of_owner = con.execute("SELECT COUNT(DISTINCT path) FROM links JOIN tags ON id=tag_id WHERE owner_kind=? AND owner=?", (t["owner_kind"], t["owner"])).fetchone()[0]
                if on_item > MOST_PER_ITEM or of_owner > MOST_ITEMS: raise Error(409, "too many")
    return {"ok": True}

def in_folder(person, vpath):
    """{name: [tag ids]} of what is in one folder. Nothing is searched for: the listing stays quick."""
    vpath = places.normal(vpath or "/")
    if not vpath: raise Error(400, "bad path")
    out = {}
    with db() as con:
        ids = [t["id"] for t in mine(con, person)]
        if not ids: return {"items": {}}
        rows = con.execute(f"SELECT tag_id, path FROM links WHERE missing_since IS NULL AND tag_id IN ({','.join('?' * len(ids))})", ids).fetchall()
    order = {ident: n for n, ident in enumerate(ids)}
    for row in rows:
        seen = person.seen_at(row["path"])
        if seen and posixpath.dirname(seen) == vpath: out.setdefault(posixpath.basename(seen), []).append(row["tag_id"])
    return {"items": {name: sorted(found, key=order.get) for name, found in out.items()}}

def find(wanted, seconds=WALK_SECONDS):
    """({(dev, ino): [(path, stat)]} of the wanted inodes wherever they are, whether all was looked at)."""
    found, until, root = {}, time.monotonic() + seconds, data_root()
    queue = [root]
    while queue:
        if time.monotonic() > until: return found, False
        try:
            with os.scandir(queue.pop()) as entries:
                for e in entries:
                    try: st = e.stat(follow_symlinks=False)
                    except OSError: continue
                    if (st.st_dev, st.st_ino) in wanted: found.setdefault((st.st_dev, st.st_ino), []).append((posixpath.relpath(e.path, root), st))
                    if stat.S_ISDIR(st.st_mode): queue.append(e.path)
        except OSError: continue
    return found, True

def _stat(path):
    try: return os.lstat(posixpath.join(data_root(), path))
    except OSError: return None

def follow(con, rows, now=None):
    """Bring these links up to date with the disk (see the module's head)."""
    now = int(time.time() if now is None else now)
    astray = []
    for row in rows:
        st = _stat(row["path"])
        if st and (st.st_dev, st.st_ino) == (row["dev"], row["ino"]):
            if (st.st_size, int(st.st_mtime)) != (row["size"], row["mtime"]) or row["missing_since"]: _keep(con, row, row["path"], st)
        else: astray.append((row, st))
    if not astray: return
    found, complete = find({(row["dev"], row["ino"]) for row, _ in astray})
    for row, st in astray:
        name = posixpath.basename(row["path"])
        # the inode alone isn't proof: a number freed is soon used again
        same = [(p, s) for p, s in found.get((row["dev"], row["ino"]), []) if stat.S_ISDIR(s.st_mode) == bool(row["dir"])
                and (posixpath.basename(p) == name or (s.st_size, int(s.st_mtime)) == (row["size"], row["mtime"]))]
        if same: _keep(con, row, *same[0])
        elif st and stat.S_ISDIR(st.st_mode) == bool(row["dir"]) and not stat.S_ISLNK(st.st_mode): _keep(con, row, row["path"], st)
        elif complete:
            if not row["missing_since"]: con.execute("UPDATE links SET missing_since=? WHERE tag_id=? AND path=?", (now, row["tag_id"], row["path"]))
            elif now - row["missing_since"] > GONE: con.execute("DELETE FROM links WHERE tag_id=? AND path=?", (row["tag_id"], row["path"]))

def _keep(con, row, path, st):
    con.execute("UPDATE OR REPLACE links SET path=?, dev=?, ino=?, size=?, mtime=?, missing_since=NULL WHERE tag_id=? AND path=?",
                (path, st.st_dev, st.st_ino, st.st_size, int(st.st_mtime), row["tag_id"], row["path"]))

def items(person, ident):
    """A tag's items, at my own paths."""
    with db() as con:
        tag_of(con, person, ident)
        follow(con, con.execute("SELECT * FROM links WHERE tag_id=?", (ident,)).fetchall())
        rows = con.execute("SELECT path, dir FROM links WHERE tag_id=? AND missing_since IS NULL", (ident,)).fetchall()
    out = []
    for row in rows:
        seen, st = person.seen_at(row["path"]), _stat(row["path"])
        if seen and st: out.append({"path": seen, "name": posixpath.basename(seen), "dir": bool(row["dir"]),
                                    "size": 0 if row["dir"] else st.st_size, "modified": int(st.st_mtime * 1000)})
    return {"items": sorted(out, key=lambda i: (not i["dir"], search.fold(i["name"])))}

def moved(person, body):
    """Drive moved or renamed something of mine: the links of it, and of what it holds, go along."""
    src, dst = places.normal(body.get("from")), places.normal(body.get("to"))
    if not src or not dst or "/" in (src, dst): raise Error(400, "bad path")
    to, _ = person.disk(dst)
    mount = person.mount_of(src)
    folder = next((d for v, d in person.tops if v == mount), None)
    if folder is None or not search.may_list(person.permissions, posixpath.dirname(src)): raise Error(404, "not found")
    old = posixpath.relpath(posixpath.join(folder, posixpath.relpath(src, mount)), data_root())
    if _stat(old): raise Error(409, "not moved")                     # only what is gone from there
    with db() as con:
        for row in con.execute("SELECT * FROM links WHERE path=? OR substr(path, 1, ?)=?", (old, len(old) + 1, old + "/")).fetchall():
            path = to + row["path"][len(old):]
            st = _stat(path)
            if st: _keep(con, row, path, st)
    return {"ok": True}

def sweep():
    with db() as con:
        follow(con, con.execute("SELECT * FROM links").fetchall())

def loop():
    while True:
        time.sleep(SWEEP_SECONDS)
        try: sweep()
        except Exception as e: print(f"tags: sweep: {type(e).__name__}", flush=True)
