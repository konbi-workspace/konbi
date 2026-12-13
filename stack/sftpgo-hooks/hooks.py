"""SFTPGo hooks backed by LLDAP (P1).

POST /auth       external auth hook: checks the password with an LDAP bind (WebDAV, SFTP,
                 web client password login). Members of FILES_GROUP get an account.
POST /prelogin   pre-login hook: runs before every login, OIDC (Authelia) included.
                 Creates the user on first login, disables it when it left FILES_GROUP.

Port 8000 is internal (SFTPGo calls it). This is also the container's entry point: it
starts the other services here (provision.py on 8003, drive_service.py on 8004, the
background loops). None has a public route.

SFTPGo semantics: auth hook answers {"username": ""} to refuse; pre-login answers 204 to
keep the user unchanged, or a user object to create/update it.
"""
import json, os, re, time
import notes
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

# LLDAP groups that are about access, not teams: no shared folder for them.
SYSTEM_GROUPS = {g.strip() for g in os.environ.get("SYSTEM_GROUPS", "mail,files").split(",") if g.strip()}
GROUPS_DIR = os.environ.get("GROUPS_DIR", "/srv/sftpgo/groups")   # one folder per group, shared by its members
# Group names: letters with accents, digits, space and . _ - ' & ( ). A folder
# and an album get this name, so no / \ : or control characters.
GROUP_RE = re.compile(r"^[^\W_][\w .'&()-]{0,63}$")

def team_groups(dns):
    """Group names from memberOf DNs, without access groups (mail, files, lldap_*)."""
    out = []
    for dn in dns:
        m = re.match(r"^cn=([^,]+),ou=groups,", dn, re.I)
        if m and m.group(1) not in SYSTEM_GROUPS and not m.group(1).startswith("lldap_") and GROUP_RE.match(m.group(1)):
            out.append(m.group(1))
    return sorted(set(out))

def lookup(uid):
    """Return (dn, mail, in_files_group, team groups, display name) for uid, or None."""
    with Connection(server, BIND_DN, BIND_PW, auto_bind=True) as c:
        c.search(f"ou=people,{BASE_DN}", f"(uid={escape_filter_chars(uid)})", SUBTREE, attributes=["mail", "memberOf", "cn"])
        if not c.entries: return None
        e = c.entries[0]
        dns = [str(g) for g in (e.memberOf.values if "memberOf" in e else [])]
        return (e.entry_dn, str(e.mail) if "mail" in e else "",
                f"cn={FILES_GROUP},ou=groups,{BASE_DN}".lower() in [d.lower() for d in dns], team_groups(dns),
                str(e.cn) if "cn" in e and str(e.cn) else uid)

def is_admin_dn(dn):
    """Is this person (their DN) in LLDAP's lldap_admin group?"""
    with Connection(server, BIND_DN, BIND_PW, auto_bind=True) as c:
        c.search(dn, "(objectClass=*)", search_scope="BASE", attributes=["memberOf"])
        want = f"cn=lldap_admin,ou=groups,{BASE_DN}".lower()
        return bool(c.entries) and want in [str(g).lower() for g in (c.entries[0].memberOf.values if "memberOf" in c.entries[0] else [])]

def uids_of_mail(mail):
    """The usernames of the people whose own address this is (lower case)."""
    with Connection(server, BIND_DN, BIND_PW, auto_bind=True) as c:
        c.search(f"ou=people,{BASE_DN}", f"(mail={escape_filter_chars(mail)})", SUBTREE, attributes=["uid", "mail"])
        return [str(e.uid).lower() for e in c.entries if "mail" in e and str(e.mail).lower() == mail]

def check_password(dn, password):
    if not password: return False
    c = Connection(server, dn, password)
    ok = c.bind(); c.unbind(); return ok

def free_path(group, used):
    """The directory of a new group folder: GROUPS_DIR/<group>, or "<group> (2)"... when
    another folder lives there (a renamed group keeps its files where they are, so the old
    name must not open them to a new group)."""
    path, n = f"{GROUPS_DIR}/{group}", 2
    while path in used: path, n = f"{GROUPS_DIR}/{group} ({n})", n + 1
    return path

_known_folders = {}          # name: when last seen; groups are renamed and deleted (admin_groups.py)
FOLDER_SEEN_SECONDS = 20
def ensure_folders(groups):
    """SFTPGo only mounts folders it already has: create missing ones (admin API)."""
    import connect
    for g in groups:
        name = f"group-{g}"
        if time.time() - _known_folders.get(name, 0) < FOLDER_SEEN_SECONDS: continue
        import urllib.parse
        code, _ = connect.sftpgo("GET", f"/api/v2/folders/{urllib.parse.quote(name)}")   # names may have spaces
        if code == 404:
            listed, folders = connect.sftpgo("GET", "/api/v2/folders?limit=500")
            if listed != 200: continue                       # unsure which directories are used: next time
            path = free_path(g, {f.get("mapped_path") for f in folders or []})
            code, body = connect.sftpgo("POST", "/api/v2/folders", {"name": name, "mapped_path": path,
                                                                   "description": f"Shared folder of the LLDAP group {g}"})
            print(f"folder {name}: created ({code})", flush=True)
        if code in (200, 201): _known_folders[name] = time.time()
        else: _known_folders.pop(name, None)

LIMITS_FILE = os.environ.get("LIMITS_FILE", "/admin-state/limits.json")

def drive_limit(uid):
    """The Drive limit in bytes the Admin service set for this person, else the default."""
    v = notes.read_json(LIMITS_FILE, {}).get(uid, {}).get("drive")
    if isinstance(v, int) and v > 0: return v
    return QUOTA_MB * 1024 * 1024

def user_object(uid, mail, status=1, groups=()):
    import mounts, places, shares
    ensure_folders(groups)
    # Each team group is a shared folder, the same storage for every member: at /<group>, or
    # in one of the person's own folders where they moved it (places.py).
    own, own_perms = mounts.kept(uid)       # their network folders, and any an administrator attached
    with places.lock:
        folders = places.entries(uid, [g for g in groups if f"group-{g}" in _known_folders], [f["virtual_path"] for f in own],
                                 shares.received(uid, groups))
    perms = {f["virtual_path"]: f.pop("_perms") for f in folders}
    return {"status": status, "username": uid, "email": mail, "home_dir": f"{HOME_ROOT}/{uid}",
            "permissions": {"/": ["*"], **own_perms, **perms},
            "virtual_folders": folders + own, "quota_size": drive_limit(uid),
            "filters": {"web_client": ["mfa-disabled", "password-change-disabled", "password-reset-disabled"],
                        "allow_api_key_auth": True}}   # the Bulwark plugin connects with a user API key

class Handler(BaseHTTPRequestHandler):
    def reply(self, code, obj=None):
        body = b"" if obj is None else json.dumps(obj).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)

    def log_request(self, code="-", size="-"):
        if self.path != "/healthz": super().log_request(code, size)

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
            return self.reply(200, user_object(uid, info[1], groups=info[3]) if ok else {"username": ""})
        if self.path.startswith("/prelogin"):
            if info and info[2]:
                return self.reply(200, user_object(uid, info[1], groups=info[3]))
            if req.get("id"):  # existing SFTPGo user who left the group: disable
                self.log_message("prelogin %s: disabled (not in %s)", uid, FILES_GROUP)
                return self.reply(200, user_object(uid, req.get("email", ""), status=0))
            return self.reply(204)  # unknown user stays unknown -> login refused
        self.reply(404)

SYNC_SECONDS = int(os.environ.get("GROUP_SYNC_SECONDS", "60"))

def sync_folders(only=None):
    """Give SFTPGo users (all of them, or those named in `only`) the shared folders of their
    LLDAP groups and the folders people shared with them, each where they keep it."""
    import connect, mounts, places, shares
    with places.lock:                     # not while someone is moving one
        shares.refresh()
        code, users = connect.sftpgo("GET", "/api/v2/users?limit=500")
        for u in users or []:
            if only is not None and u["username"] not in only: continue
            info = lookup(u["username"])
            groups = info[3] if info and info[2] else []
            given = shares.received(u["username"], groups) if info and info[2] else []     # by every group they are in
            ensure_folders(groups)
            groups = [g for g in groups if f"group-{g}" in _known_folders]
            taken = [f["virtual_path"] for f in mounts.attached(u)]
            want = {f["virtual_path"]: (f["name"], f["quota_size"], tuple(sorted(f["_perms"]))) for f in places.entries(u["username"], groups, taken, given)}
            have = {f["virtual_path"]: (f["name"], f.get("quota_size"), tuple(sorted((u.get("permissions") or {}).get(f["virtual_path"]) or [])))
                    for f in u.get("virtual_folders") or [] if places.kind_of(f["name"])}
            if want == have: continue
            c = places.apply(u, groups, given)
            print(f"shared folders {u['username']}: {sorted(have)} -> {sorted(want)} ({c})", flush=True)

def sync_group_folders():
    """Drive signs in with an API key, which skips the login hooks: so also keep every
    SFTPGo user's group folders in line with LLDAP on a timer."""
    import time
    while True:
        try: sync_folders()
        except Exception as e: print(f"group folder sync: {e}", flush=True)
        time.sleep(SYNC_SECONDS)

if __name__ == "__main__":
    import sys, threading
    sys.modules["hooks"] = sys.modules[__name__]   # one copy: modules that "import hooks" share its folder cache
    threading.Thread(target=sync_group_folders, daemon=True).start()
    import provision
    threading.Thread(target=provision.serve, daemon=True).start() # port 8003: automatic keys for Bulwark
    if os.environ.get("IMMICH_URL"):
        import group_albums
        threading.Thread(target=group_albums.loop, daemon=True).start()   # Photos: an album per team group
    import tags
    threading.Thread(target=tags.loop, daemon=True).start()   # Drive's tags follow moved files
    import drive_service
    threading.Thread(target=drive_service.serve, daemon=True).start() # port 8004: Drive's shared folders
    import shrink
    shrink.Server(("0.0.0.0", 8000), Handler).serve_forever()
