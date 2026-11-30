"""Automatic keys for Bulwark plugins (Bulwark konbi patch, lib/plugin-secrets/provision.ts).

POST /provision on port 8003, internal network only (no Caddy route). Bulwark sends
{pluginId, credentialId, username, ts} signed with PROVISION_SECRET (HMAC-SHA256 hex in
X-Provision-Signature); `username` is the account Stalwart authenticated. This checks
the signature and age, that the person may use the app (LLDAP), and answers
{secret, origin, username} with a key for that person only:
  drive/sftpgo   a user-scope SFTPGo API key (connect.issue_key)
  photos/immich  an Immich key with the Photos plugin's permissions (immich_connect)
  tasks/vikunja  a Vikunja token for the Tasks plugin (vikunja_connect)
  tasks/caldav, ai/service, projects/service, drive/projects
                 keys of the konbi service on port 8004 (caldav_tokens.py), each for its
                 plugin's routes only (key_routes.py)
"""
import hmac, hashlib, json, os, re, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from hooks import USERNAME_RE, lookup, uids_of_mail

SECRET = os.environ.get("PROVISION_SECRET", "").encode()
MAX_AGE = 120

def backends():
    import connect
    files = lambda info: bool(info[2])
    sftpgo_origin = os.environ.get("SFTPGO_PUBLIC_ORIGIN", connect.PUBLIC)
    out = {"drive/sftpgo": (lambda uid, info: connect.issue_key(uid, info[1]), files, sftpgo_origin)}
    if os.environ.get("IMMICH_URL"):
        from immich_connect import ImmichBackend
        im = ImmichBackend()
        photos = lambda info: bool(info[2] and info[1])
        out["photos/immich"] = (im.issue, photos, im.public)
    if os.environ.get("VIKUNJA_URL"):
        import vikunja_connect as vc
        out["tasks/vikunja"] = (vc.issue, lambda info: bool(info[1]), vc.ORIGIN)   # anyone with a mail address
        import caldav_tokens as ct
        out["tasks/caldav"] = (ct.issue, lambda info: bool(info[1]), ct.ORIGIN)    # phone passwords, see caldav_tokens.py
    import caldav_tokens as ct                           # port 8004, with or without Tasks
    out["ai/service"] = (ct.issue_for("ai"), lambda info: bool(info[1]), ct.ORIGIN)      # local AI: sorting switch (same service)
    out["projects/service"] = (ct.issue_for("projects"), lambda info: bool(info[1]), ct.ORIGIN)   # Projects (projects.py)
    out["drive/projects"] = (ct.issue_for("drive-projects"), lambda info: bool(info[1]), ct.ORIGIN)   # Drive: project folders
    return out

def uid_of(username, owners=uids_of_mail):
    """Whom the webmail says is signed in: a directory username, or a person's own address.
    An address is looked up as one: its first part need not be that person's username, and
    may be someone else's. "" when it is nobody's, or more than one person's."""
    name = str(username or "").strip().lower()
    if "@" in name:
        found = owners(name)
        name = found[0] if len(found) == 1 else ""
    return name if USERNAME_RE.match(name) else ""

class Handler(BaseHTTPRequestHandler):
    server_version = "konbi-provision"
    table = None

    def log_request(self, code="-", size="-"):
        if self.path != "/healthz": super().log_request(code, size)

    def send(self, code, body):
        raw = json.dumps(body).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw))); self.send_header("Cache-Control", "no-store")
        self.end_headers(); self.wfile.write(raw)

    def do_GET(self):
        self.send(200 if self.path == "/healthz" else 404, {"ok": self.path == "/healthz"})

    def do_POST(self):
        if self.path != "/provision": return self.send(404, {"error": "not found"})
        if len(SECRET) < 32: return self.send(503, {"error": "not configured"})
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0 or n > 4096: return self.send(400, {"error": "bad body"})
        body = self.rfile.read(n)
        want = hmac.new(SECRET, body, hashlib.sha256).hexdigest()
        if not hmac.compare_digest(want, self.headers.get("X-Provision-Signature", "")):
            return self.send(401, {"error": "bad signature"})
        try: req = json.loads(body)
        except ValueError: return self.send(400, {"error": "bad json"})
        if abs(time.time() - float(req.get("ts", 0))) > MAX_AGE: return self.send(401, {"error": "stale"})
        kind = f"{req.get('pluginId')}/{req.get('credentialId')}"
        entry = self.table.get(kind)
        if not entry: return self.send(404, {"error": "unknown credential"})
        uid = uid_of(req.get("username"))
        info = lookup(uid) if uid else None
        issue, allowed, origin = entry
        if not info or not allowed(info): return self.send(403, {"error": "no access"})
        try: key = issue(uid, info)
        except Exception as e:
            self.log_message("provision %s for %s failed: %s", kind, uid, e)
            return self.send(502, {"error": "upstream"})
        self.log_message("provision %s for %s: key issued", kind, uid)
        self.send(200, {"secret": key, "origin": origin, "username": uid})

def serve():
    Handler.table = backends()
    ThreadingHTTPServer(("0.0.0.0", 8003), Handler).serve_forever()
