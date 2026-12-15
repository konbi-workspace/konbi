"""Automatic keys for Bulwark plugins (Bulwark konbi patch, lib/plugin-secrets/provision.ts).

POST /provision on port 8003, internal network only (no Caddy route). Bulwark sends
{pluginId, credentialId, username, ts} signed with PROVISION_SECRET (HMAC-SHA256 hex in
X-Provision-Signature); `username` is the account Stalwart authenticated. This checks
the signature and age, that the person may use the app (LLDAP), and answers
{secret, origin, username} with a key for that person only:
  drive/sftpgo    a user-scope SFTPGo API key (connect.issue_key)
  drive/projects  a key of konbi's service for Drive on port 8004 (drive_service.py)
  tags/service    another key of that service, for the Tags panel: tags only
  photos/immich   an Immich key with the Photos plugin's permissions (immich_connect)
  account/service a key of the same service for one's own password (the Password page)
  events/service  a key of the same service for the week's films only (the Events app)
  admin/service   a key of the Admin service on port 8005 (admin_service.py), for members of lldap_admin only
"""
import brand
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
        # Tags on photos: keys that may read and set Immich tags, and no more.
        out["tags/immich"] = (im.issue_tags(f"Tags ({brand.NAME})"), photos, im.public)
        out["photos/immich-tags"] = (im.issue_tags(f"Photos tags ({brand.NAME})"), photos, im.public)
    import drive_service as ds
    out["drive/projects"] = (ds.issue, lambda info: bool(info[1]), ds.ORIGIN)   # Drive: shared folders
    out["tags/service"] = (lambda uid, info: ds.issue(uid, info, ds.TAGS_PURPOSE), lambda info: bool(info[1]), ds.ORIGIN)   # the Tags panel
    out["chat/tags"] = (lambda uid, info: ds.issue(uid, info, ds.TAGS_COLORS), lambda info: bool(info[1]), ds.ORIGIN)     # Memos: the tags' colours
    out["photos/tags"] = (lambda uid, info: ds.issue(uid, info, ds.TAGS_READ), lambda info: bool(info[1]), ds.ORIGIN)   # Photos: the list of tags
    import admin_keys
    from hooks import is_admin_dn
    out["account/service"] = (admin_keys.issue_account, lambda info: bool(info[1]), admin_keys.ORIGIN)   # Password page: anyone with an account
    out["events/service"] = (admin_keys.issue_movies, lambda info: bool(info[1]), admin_keys.ORIGIN)   # Events: the week's films, anyone with an account
    out["wordsearch/service"] = (admin_keys.issue_games, lambda info: bool(info[1]), admin_keys.ORIGIN)   # word search: the daily ranking, anyone with an account
    out["admin/service"] = (admin_keys.issue, lambda info: is_admin_dn(info[0]), admin_keys.ORIGIN)   # Admin: administrators only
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
    import shrink
    shrink.Server(("0.0.0.0", 8003), Handler).serve_forever()
