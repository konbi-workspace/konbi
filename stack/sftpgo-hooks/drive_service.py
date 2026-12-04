"""konbi's own service for the Drive plugin, port 8004 (places.py: where each person keeps
the shared folders).

Bulwark provisions a credential per user (provision.py, issue below): a random key, sent by
the plugin as "Authorization: Bearer <key>" through Bulwark's proxy, which only forwards it
here. The key names the user and opens the plugin's routes only (key_routes.py):
  GET    /drive/shared     my shared folders and where they are
  POST   /drive/move       {from, to}: move a shared folder, or a folder of mine that holds one
  POST   /drive/shrink     {path, level, word}: a smaller copy of a PDF -> {job} (shrink.py)
  GET    /drive/shrink/ID  -> {state, error?, result?, before?, after?}
  GET    /project-folders  -> []   Drive asks about projects; the stack has none
  GET    /project-folder   -> {}
"""
import json, os, re, secrets, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import key_routes

ORIGIN = "http://sftpgo-hooks:8004"
PURPOSE = "drive-projects"          # the plugin's credential is drive/projects (bulwark-sftpgo)
# The name dates from this service's first use; keys already handed out are in it.
KEYS = os.path.join(os.environ.get("STATE_DIR", "/state"), "caldav-keys.json")
NO_PROJECTS = {"/project-folders": [], "/project-folder": {}}
_lock = threading.Lock()

def _load():
    try:
        with open(KEYS) as f: return json.load(f)
    except (OSError, ValueError): return {}

def _save(d):
    tmp = KEYS + ".tmp"
    with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f: json.dump(d, f)
    os.replace(tmp, KEYS)

def issue(uid, info):
    """provision.py: a fresh key for uid; their older one stops working."""
    key = secrets.token_urlsafe(32)
    tag = f"{uid}|{PURPOSE}"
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

    def do_GET(self):
        if self.path == "/healthz": return self.send(200, {"ok": True})
        path = self.path.split("?", 1)[0]
        job = re.fullmatch(r"/drive/shrink/([A-Za-z0-9_-]+)", path)
        if path != "/drive/shared" and path not in NO_PROJECTS and not job: return self.send(404, {"error": "not found"})
        uid = self._who()
        if not uid: return
        if job:
            import shrink
            try: return self.send(200, shrink.status(uid, job.group(1)))
            except shrink.Error as e: return self.send(e.status, {"error": e.code})
        if path in NO_PROJECTS: return self.send(200, NO_PROJECTS[path])
        import places
        try: self.send(200, places.shared(uid))
        except places.Error as e: self.send(e.status, {"error": e.code})
        except Exception as e: self._failed(e)

    def do_POST(self):
        path = self.path.split("?", 1)[0]
        if path not in ("/drive/move", "/drive/shrink"): return self.send(404, {"error": "not found"})
        uid = self._who()
        if not uid: return
        try: body = json.loads(self.rfile.read(min(int(self.headers.get("Content-Length") or 0), 8 * 1024)) or b"{}")
        except ValueError: return self.send(400, {"error": "bad json"})
        if not isinstance(body, dict): return self.send(400, {"error": "bad json"})
        if path == "/drive/shrink": return self._shrink(uid, body)
        import places
        try:
            places.move(uid, body.get("from"), body.get("to"))
            self.log_message("shared folder moved by %s", uid)
            self.send(200, {"ok": True})
        except places.Error as e: self.send(e.status, {"error": e.code})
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

    def _failed(self, e):
        self.log_message("drive: %s", type(e).__name__); self.send(502, {"error": "upstream"})

def serve():
    import shrink
    shrink.Server(("0.0.0.0", 8004), Handler).serve_forever()
