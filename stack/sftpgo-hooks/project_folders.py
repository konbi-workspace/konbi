"""A project's folder can be any Drive folder, anywhere, and can be moved (wiki decision 57).

The project remembers the folder by what a move keeps on disk: its inode and creation
time (SFTPGo moves folders with a rename, between personal and shared space too). It
also keeps the last path seen; when the folder isn't there any more, the data is
searched for it. Nothing is written in anyone's folders: sftpgo-hooks mounts SFTPGo's
data read-only, at the same paths.

Linking changes no permission. People see the folder where Drive already lets them: in
their own files (its owner), or in a shared folder (its members)."""
import ctypes, os, posixpath, stat, struct, threading, time

HOME_ROOT = os.environ.get("HOME_ROOT", "/srv/sftpgo/data")
GROUPS_DIR = os.environ.get("GROUPS_DIR", "/srv/sftpgo/groups")
MISSING_SECONDS = 60          # a folder not found isn't searched for again before this

_libc = ctypes.CDLL(None, use_errno=True)
_lock = threading.Lock()
_missing = {}                 # (ino, born) -> when it was last searched for in vain

def identity(path):
    """{"ino", "born", "dev"} of the folder at path (not through a link), or None."""
    buf = ctypes.create_string_buffer(256)                            # struct statx
    AT_FDCWD, NOFOLLOW, WANT = -100, 0x100, 0x1 | 0x100 | 0x800       # type, inode, creation time
    if _libc.statx(AT_FDCWD, os.fsencode(path), NOFOLLOW, WANT, buf) != 0: return None
    if not stat.S_ISDIR(struct.unpack_from("H", buf, 28)[0]): return None
    ino = struct.unpack_from("Q", buf, 32)[0]
    sec, nsec = struct.unpack_from("qI", buf, 80)
    born = sec * 10**9 + nsec if struct.unpack_from("I", buf, 0)[0] & 0x800 else 0
    return {"ino": ino, "born": born, "dev": os.lstat(path).st_dev}

def same(a, b):
    return bool(a and b) and a["ino"] == b["ino"] and a["born"] == b["born"]

def within(path, root):
    return path == root or path.startswith(root.rstrip("/") + "/")

def search(wanted, roots=None):
    """The path of the folder with this identity, looking through all of Drive's data."""
    for root in roots or (HOME_ROOT, GROUPS_DIR):
        stack = [root]
        while stack:
            try: entries = list(os.scandir(stack.pop()))
            except OSError: continue
            for e in entries:
                try:
                    if not e.is_dir(follow_symlinks=False): continue
                    if e.inode() == wanted["ino"] and same(identity(e.path), wanted): return e.path
                except OSError: continue
                stack.append(e.path)
    return None

def locate(link, roots=None):
    """Where the linked folder is now: its path, or None (deleted). `link` is the stored
    {"path", "ino", "born", "dev"}; it is updated in place when the folder moved."""
    here = identity(link["path"])
    if same(here, link): return link["path"]
    key = (link["ino"], link["born"])
    with _lock:
        if time.monotonic() - _missing.get(key, -MISSING_SECONDS) < MISSING_SECONDS: return None
    found = search(link, roots)
    if found:
        link["path"] = found; link.update(identity(found) or {})
        return found
    # The data moved to another disk (restore, new server): inodes changed, paths didn't.
    if here and here["dev"] != link.get("dev"):
        link.update(here)
        return link["path"]
    with _lock: _missing[key] = time.monotonic()
    return None

def normal(vpath):
    """A Drive path as the person sees it, cleaned: "/a/b". None for nonsense."""
    if not isinstance(vpath, str) or not vpath or len(vpath) > 1000 or "\x00" in vpath: return None
    parts = [p for p in vpath.split("/") if p]
    if any(p in (".", "..") for p in parts): return None
    return "/" + "/".join(parts)

def to_disk(roots, vpath):
    """The directory behind a person's Drive path, or None. `roots` is [(disk, drive path)]:
    their home ("/") and their shared folders ("/<name>"). Links are not followed."""
    for disk, mount in sorted(roots, key=lambda r: len(r[1]), reverse=True):
        if not within(vpath, mount): continue
        rel = vpath[len(mount):].strip("/")
        path = posixpath.join(disk, rel) if rel else disk
        if os.path.realpath(path) != posixpath.join(os.path.realpath(disk), rel).rstrip("/"): return None
        return path if os.path.isdir(path) else None
    return None

def to_drive(roots, path):
    """The Drive path under which a person sees the directory, or None."""
    hits = [(disk, mount) for disk, mount in roots if within(path, disk)]
    if not hits: return None
    disk, mount = max(hits, key=lambda r: len(r[0]))
    return normal(posixpath.join(mount, path[len(disk):].strip("/")))
