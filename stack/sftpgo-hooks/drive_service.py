"""konbi's own service for the Drive plugin, port 8004 (places.py: where each person keeps
the shared folders).

Bulwark provisions a credential per user (provision.py, issue below): a random key, sent by
the plugin as "Authorization: Bearer <key>" through Bulwark's proxy, which only forwards it
here. The key names the user and opens the plugin's routes only (key_routes.py):
  GET    /drive/shared     my shared folders and where they are
  POST   /drive/move       {from, to}: move a shared folder, or a folder of mine that holds one
  POST   /drive/shrink     {path, level, word}: a smaller copy of a PDF -> {job} (shrink.py)
  GET    /drive/shrink/ID  -> {state, error?, result?, before?, after?}
  POST   /drive/shrink-file?level=  body: a PDF (25 MB) -> the rewritten PDF (Mail's "Compress")
  GET    /drive/search?q=  names in my own and shared folders (search.py)
  GET    /drive/usage      the space my files take and may take (usage.py)
  GET    /drive/tags       ... and the other /drive/tags routes: tags on files and folders (tags.py)
  GET    /drive/shares     {owned, received}: folders I share, and shared with me (shares.py)
  GET    /drive/shares/people?q=   people and groups I may share with
  POST   /drive/shares     {path, members: [{type: user|group, id, right: r|rw, share?}]} -> {id}
  POST   /drive/shares/ID  {members}: add or change (the owner, or one allowed to share on)
  DELETE /drive/shares/ID[?member=user:ID|group:NAME]   stop sharing; or take one away; or leave
  GET    /drive/mounts     my network folders (mounts.py)
  POST   /drive/mounts     {name, host, port, username, password | private_key, passphrase?, remote}
  DELETE /drive/mounts/ID  take one of mine away (nothing is deleted on the other server)
  GET    /project-folders  -> []   Drive asks about projects; the stack has none
  GET    /project-folder   -> {}
"""
import json, os, re, secrets, threading, urllib.parse
import notes
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import key_routes

ORIGIN = "http://sftpgo-hooks:8004"
PURPOSE = "drive-projects"          # the plugin's credential is drive/projects (bulwark-sftpgo)
TAGS_PURPOSE = "tags"              # the Tags panel's, tags/service (bulwark-tags): tags only
TAGS_READ = "tags-read"
TAGS_COLORS = "tags-colors"        # Memos: the colour of each tag (a purpose of its own: one key per purpose)
# The name dates from this service's first use; keys already handed out are in it.
KEYS = os.path.join(os.environ.get("STATE_DIR", "/state"), "caldav-keys.json")
NO_PROJECTS = {"/project-folders": [], "/project-folder": {}}
_lock = threading.Lock()

def _load():
    return notes.read_json(KEYS, {})

def _save(d):
    tmp = KEYS + ".tmp"
    with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f: json.dump(d, f)
    os.replace(tmp, KEYS)

def issue(uid, info, purpose=PURPOSE):
    """provision.py: a fresh key for uid; their older one of the same purpose stops working."""
    key = secrets.token_urlsafe(32)
    tag = f"{uid}|{purpose}"
    with _lock:
        d = {k: v for k, v in _load().items() if v != tag}
        d[key] = tag; _save(d)
    return key

def _holder(header):
    """(uid, purpose) of the request's key, or (None, None)."""
    m = re.match(r"Bearer\s+(\S+)$", header or "")
    if not m: return None, None
    with _lock: v = _load().get(m.group(1))
    if not v: return None, None
    uid, _, purpose = str(v).partition("|")
    return uid, purpose

class Handler(BaseHTTPRequestHandler):
    server_version = "konbi-drive"

    def log_request(self, code="-", size="-"):
        if self.path == "/healthz": return                    # the container's health check
        self.log_message('"%s %s" %s', self.command, self.path.split("?", 1)[0], getattr(code, "value", code))

    def send(self, code, body=None):
        raw = json.dumps(body).encode() if body is not None else b""
        self.send_response(code)
        if body is not None: self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw))); self.send_header("Cache-Control", "no-store")
        self.end_headers(); self.wfile.write(raw)

    def _who(self):
        """The person whose key this is, if the key opens this route; else answers and None."""
        uid, purpose = _holder(self.headers.get("Authorization"))
        if not uid: return self.send(401, {"error": "unknown key"})
        path = self.path.split("?", 1)[0]
        if not key_routes.allowed(purpose, self.command, path):
            self.log_message("refused: a %s key of %s for %s %s", purpose, uid, self.command, path)
            return self.send(403, {"error": "not for this key"})
        return uid

    def _tags(self, method):
        """Drive's tags (tags.py): only for someone who (still) uses Drive."""
        path, _, query = self.path.partition("?")
        one = re.fullmatch(r"/drive/tags/([0-9a-f]{12})", path)
        known = {"GET": ("/drive/tags", "/drive/tags/in", "/drive/tags/items"), "POST": ("/drive/tags", "/drive/tags/apply", "/drive/tags/moved"), "DELETE": ()}
        if path not in known[method] and not (one and method != "GET"): return self.send(404, {"error": "not found"})
        uid = self._who()
        if not uid: return
        body = {}
        if method == "POST":
            try: body = json.loads(self.rfile.read(min(int(self.headers.get("Content-Length") or 0), 512 * 1024)) or b"{}")
            except ValueError: return self.send(400, {"error": "bad json"})
            if not isinstance(body, dict): return self.send(400, {"error": "bad json"})
        args = {k: v[0] for k, v in urllib.parse.parse_qs(query).items()}
        import tags
        from hooks import lookup
        try:
            info = lookup(uid)
            if not info or not info[2]: return self.send(403, {"error": "forbidden"})
            person = tags.who(uid, info[3])
            if one: return self.send(200, tags.delete(person, one[1]) if method == "DELETE" else tags.change(person, one[1], body))
            if path == "/drive/tags": return self.send(201, tags.create(person, body)) if method == "POST" else self.send(200, tags.listing(person))
            if path == "/drive/tags/apply": return self.send(200, tags.apply(person, body))
            if path == "/drive/tags/moved": return self.send(200, tags.moved(person, body))
            if path == "/drive/tags/in": return self.send(200, tags.in_folder(person, args.get("path")))
            return self.send(200, tags.items(person, args.get("tag")))
        except tags.Error as e: self.send(e.status, {"error": e.code})
        except Exception as e: self._failed(e)

    def do_GET(self):
        if self.path.split("?", 1)[0].startswith("/drive/tags"): return self._tags("GET")
        if self.path == "/healthz": return self.send(200, {"ok": True})
        path = self.path.split("?", 1)[0]
        job = re.fullmatch(r"/drive/shrink/([A-Za-z0-9_-]+)", path)
        if path not in ("/drive/shared", "/drive/shares", "/drive/shares/people", "/drive/mounts", "/drive/search", "/drive/usage", "/drive/sync", "/drive/sync/paths", "/drive/sites") and path not in NO_PROJECTS and not job: return self.send(404, {"error": "not found"})
        uid = self._who()
        if not uid: return
        if job:
            import shrink
            try: return self.send(200, shrink.status(uid, job.group(1)))
            except shrink.Error as e: return self.send(e.status, {"error": e.code})
        if path in NO_PROJECTS: return self.send(200, NO_PROJECTS[path])
        if path == "/drive/shares": return self._shares(uid, lambda shares: (200, shares.listing(uid)))
        if path == "/drive/shares/people":
            q = urllib.parse.parse_qs(self.path.partition("?")[2]).get("q", [""])[0]                 # the words aren't logged
            return self._shares(uid, lambda shares: (200, shares.candidates(uid, q)))
        if path == "/drive/mounts": return self._mounts(uid, lambda mounts, info: (200, mounts.listing(uid)))
        if path == "/drive/search": return self._search(uid)
        if path == "/drive/usage": return self._usage(uid)
        if path == "/drive/sites":
            import sites
            try: return self.send(200, sites.paths(uid))
            except Exception as e: return self._failed(e)
        if path == "/drive/sync/paths": return self._sync(uid, lambda devsync: (200, devsync.paths(uid)))
        if path == "/drive/sync": return self._sync(uid, lambda devsync: (200, devsync.listing(uid)))
        import places
        try: self.send(200, places.shared(uid))
        except places.Error as e: self.send(e.status, {"error": e.code})
        except Exception as e: self._failed(e)

    def do_POST(self):
        if self.path.split("?", 1)[0].startswith("/drive/tags"): return self._tags("POST")
        path = self.path.split("?", 1)[0]
        if path == "/drive/shrink-file": return self._shrink_file()           # its body is a PDF, not JSON
        one = re.fullmatch(r"/drive/shares/([0-9a-f]{12})", path)
        if path not in ("/drive/move", "/drive/shares", "/drive/shrink", "/drive/mounts", "/drive/sync/devices", "/drive/sync/folders", "/drive/sync/look", "/drive/sync/offers") and not one: return self.send(404, {"error": "not found"})
        uid = self._who()
        if not uid: return
        most = 32 * 1024 if path == "/drive/mounts" else 8 * 1024          # a private key is long
        try: body = json.loads(self.rfile.read(min(int(self.headers.get("Content-Length") or 0), most)) or b"{}")
        except ValueError: return self.send(400, {"error": "bad json"})
        if not isinstance(body, dict): return self.send(400, {"error": "bad json"})
        if path == "/drive/shrink": return self._shrink(uid, body)
        if path == "/drive/shares": return self._shares(uid, lambda shares: (201, {"id": shares.share(uid, body.get("path"), body.get("members"))}), "folder shared")
        if one: return self._shares(uid, lambda shares: (200, {"id": shares.add(uid, one.group(1), body.get("members"))}), "share changed")
        if path == "/drive/sync/look": return self._sync(uid, lambda devsync: (200, devsync.look(uid)))
        if path == "/drive/sync/offers": return self._sync(uid, lambda devsync: (201, devsync.accept_offer(uid, body)), "offer accepted")
        if path == "/drive/sync/devices": return self._sync(uid, lambda devsync: (201, devsync.add_device(uid, body)), "device added")
        if path == "/drive/sync/folders": return self._sync(uid, lambda devsync: (201, devsync.add_folder(uid, body)), "folder added")
        if path == "/drive/mounts": return self._mounts(uid, lambda mounts, info: (201, mounts.add(uid, info[1], body)), "added")
        import places
        try:
            places.move(uid, body.get("from"), body.get("to"))
            self.log_message("shared folder moved by %s", uid)
            self.send(200, {"ok": True})
        except places.Error as e: self.send(e.status, {"error": e.code})
        except Exception as e: self._failed(e)

    def do_DELETE(self):
        if self.path.split("?", 1)[0].startswith("/drive/tags"): return self._tags("DELETE")
        path = self.path.split("?", 1)[0]
        found = re.fullmatch(r"/drive/mounts/([A-Za-z0-9._-]+)", path)
        one = re.fullmatch(r"/drive/shares/([0-9a-f]{12})", path)
        sync = re.fullmatch(r"/drive/sync/(devices|folders)/([A-Za-z0-9._-]+)", path)
        if not found and not sync and not one: return self.send(404, {"error": "not found"})
        uid = self._who()
        if not uid: return
        if one:
            member = urllib.parse.parse_qs(self.path.partition("?")[2]).get("member", [None])[0]
            return self._shares(uid, lambda shares: (200, shares.unshare(uid, one.group(1), member) or {"ok": True}), "share removed")
        if sync:
            what, ident = sync.groups()
            return self._sync(uid, lambda devsync: (200, (devsync.remove_device if what == "devices" else devsync.remove_folder)(uid, ident) or {"ok": True}), what[:-1] + " removed")
        self._mounts(uid, lambda mounts, info: (200, mounts.remove(uid, found.group(1)) or {"ok": True}), "removed")

    def _mounts(self, uid, act, done=None):
        """Network folders: only for someone who (still) uses Drive."""
        import mounts
        from hooks import lookup
        try:
            info = lookup(uid)
            if not info or not info[2]: return self.send(403, {"error": "forbidden"})
            status, answer = act(mounts, info)
            if done: self.log_message("network folder %s by %s", done, uid)
            self.send(status, answer)
        except mounts.Error as e: self.send(e.status, {"error": e.code})
        except Exception as e: self._failed(e)

    def _shares(self, uid, act, done=None):
        """Folders shared with people of the directory: only for someone who (still) uses Drive."""
        import shares
        from hooks import lookup
        try:
            info = lookup(uid)
            if not info or not info[2]: return self.send(403, {"error": "forbidden"})
            status, answer = act(shares)
            if done: self.log_message("%s by %s", done, uid)
            self.send(status, answer)
        except shares.Error as e: self.send(e.status, {"error": e.code})
        except Exception as e: self._failed(e)

    def _shrink(self, uid, body):
        import shrink
        from hooks import lookup
        try:
            info = lookup(uid)
            if not info or not info[2]: return self.send(403, {"error": "forbidden"})   # not (or no longer) a Drive user
            job = shrink.submit(uid, info[1], body.get("path"), body.get("level"), body.get("word"))
            self.log_message("shrink asked by %s", uid)
            self.send(202, {"job": job})
        except shrink.Error as e: self.send(e.status, {"error": e.code})
        except Exception as e: self._failed(e)

    def _shrink_file(self):
        import shrink
        from hooks import lookup
        uid = self._who()
        if not uid: return
        try:
            info = lookup(uid)
            if not info or not info[2]: return self.send(403, {"error": "forbidden"})
            level = urllib.parse.parse_qs(self.path.partition("?")[2]).get("level", [""])[0]
            raw = shrink.once(uid, level, self.rfile, int(self.headers.get("Content-Length") or 0))
            self.log_message("attachment shrunk for %s", uid)
            self.send_response(200); self.send_header("Content-Type", "application/pdf")
            self.send_header("Content-Length", str(len(raw))); self.end_headers(); self.wfile.write(raw)
        except shrink.Error as e: self.send(e.status, {"error": e.code})
        except Exception as e: self._failed(e)

    def _search(self, uid):
        import search
        from hooks import lookup
        try:
            info = lookup(uid)
            if not info or not info[2]: return self.send(403, {"error": "forbidden"})
            q = urllib.parse.parse_qs(self.path.partition("?")[2]).get("q", [""])[0]
            self.send(200, search.search(uid, q))                          # the words aren't logged
        except search.Error as e: self.send(e.status, {"error": e.code})
        except Exception as e: self._failed(e)

    def _usage(self, uid):
        import usage
        from hooks import lookup
        try:
            info = lookup(uid)
            if not info or not info[2]: return self.send(403, {"error": "forbidden"})
            self.send(200, usage.of(uid))
        except usage.Error as e: self.send(e.status, {"error": e.code})
        except Exception as e: self._failed(e)

    def _sync(self, uid, act, done=None):
        """Sync with my devices (Syncthing): only for someone who (still) uses Drive."""
        import devsync
        from hooks import lookup
        try:
            info = lookup(uid)
            if not info or not info[2]: return self.send(403, {"error": "forbidden"})
            status, answer = act(devsync)
            if done: self.log_message("sync %s by %s", done, uid)
            self.send(status, answer)
        except devsync.Error as e: self.send(e.status, {"error": e.code})
        except Exception as e: self._failed(e)

    def _failed(self, e):
        self.log_message("drive: %s", type(e).__name__); self.send(502, {"error": "upstream"})

def serve():
    import shrink
    shrink.Server(("0.0.0.0", 8004), Handler).serve_forever()
