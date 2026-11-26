"""SFTPGo hooks backed by LLDAP (P1).

POST /auth       external auth hook: checks the password with an LDAP bind (WebDAV, SFTP,
                 web client password login). Members of FILES_GROUP get an account.
POST /prelogin   pre-login hook: runs before every login, OIDC (Authelia) included.
                 Creates the user on first login, disables it when it left FILES_GROUP.

Port 8000 is internal (SFTPGo calls it). connect.py serves the public "Connect SFTPGo"
flow for the Bulwark plugin on port 8001.

SFTPGo semantics: auth hook answers {"username": ""} to refuse; pre-login answers 204 to
keep the user unchanged, or a user object to create/update it.
"""
import json, os, re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from ldap3 import Server, Connection, SUBTREE
from ldap3.utils.conv import escape_filter_chars

LDAP_URL = os.environ.get("LDAP_URL", "ldap://lldap:3890")
BASE_DN = os.environ["LDAP_BASE_DN"]
BIND_DN = os.environ["LDAP_BIND_DN"]
BIND_PW = os.environ["LDAP_BIND_PASSWORD"]
FILES_GROUP = os.environ.get("FILES_GROUP", "files")
QUOTA_MB = int(os.environ.get("DEFAULT_QUOTA_MB", "10240"))
HOME_ROOT = os.environ.get("HOME_ROOT", "/srv/sftpgo/data")
USERNAME_RE = re.compile(r"^[a-z0-9._-]{2,64}$")
server = Server(LDAP_URL)

def lookup(uid):
    """Return (dn, mail, in_files_group) for uid, or None."""
    with Connection(server, BIND_DN, BIND_PW, auto_bind=True) as c:
        c.search(f"ou=people,{BASE_DN}", f"(uid={escape_filter_chars(uid)})", SUBTREE, attributes=["mail", "memberOf"])
        if not c.entries: return None
        e = c.entries[0]
        groups = [str(g).lower() for g in (e.memberOf.values if "memberOf" in e else [])]
        return e.entry_dn, str(e.mail) if "mail" in e else "", f"cn={FILES_GROUP},ou=groups,{BASE_DN}".lower() in groups

def check_password(dn, password):
    if not password: return False
    c = Connection(server, dn, password)
    ok = c.bind(); c.unbind(); return ok

def user_object(uid, mail, status=1):
    return {"status": status, "username": uid, "email": mail, "home_dir": f"{HOME_ROOT}/{uid}",
            "permissions": {"/": ["*"]}, "quota_size": QUOTA_MB * 1024 * 1024,
            "filters": {"web_client": ["mfa-disabled", "password-change-disabled", "password-reset-disabled"],
                        "allow_api_key_auth": True}}   # the Bulwark plugin connects with a user API key

class Handler(BaseHTTPRequestHandler):
    def reply(self, code, obj=None):
        body = b"" if obj is None else json.dumps(obj).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)

    def do_GET(self):
        self.reply(200, {"ok": True}) if self.path == "/healthz" else self.reply(404)

    def do_POST(self):
        req = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
        uid = (req.get("username") or "").lower()
        if not USERNAME_RE.match(uid):
            return self.reply(200, {"username": ""}) if self.path.startswith("/auth") else self.reply(204)
        info = lookup(uid)
        if self.path.startswith("/auth"):
            ok = bool(info and info[2] and check_password(info[0], req.get("password", "")))
            self.log_message("auth %s: %s", uid, "ok" if ok else "refused")
            return self.reply(200, user_object(uid, info[1]) if ok else {"username": ""})
        if self.path.startswith("/prelogin"):
            if info and info[2]:
                return self.reply(200, user_object(uid, info[1]))
            if req.get("id"):  # existing SFTPGo user who left the group: disable
                self.log_message("prelogin %s: disabled (not in %s)", uid, FILES_GROUP)
                return self.reply(200, user_object(uid, req.get("email", ""), status=0))
            return self.reply(204)  # unknown user stays unknown -> login refused
        self.reply(404)

if __name__ == "__main__":
    import threading, connect
    threading.Thread(target=connect.serve, daemon=True).start()   # port 8001, see connect.py
    ThreadingHTTPServer(("0.0.0.0", 8000), Handler).serve_forever()
