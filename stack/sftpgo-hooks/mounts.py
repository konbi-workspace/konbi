"""A person's own network folders in Drive: another SFTP server's folder, shown in their
Drive (drive_service.py: /drive/mounts; README, "Network folders").

Each is an SFTPGo virtual folder "net-<uid>-<id>" attached to that person alone. SFTPGo
keeps the password or key, encrypted, and does the connecting; nothing is copied here and
removing a folder deletes nothing on the other server.

Since SFTPGo opens the connection from inside the stack, only public addresses are taken
(.env DRIVE_NETWORK_HOSTS lists exceptions, "host:port"), and the server's host keys are
read when the folder is added and pinned: a name that later points elsewhere is refused
before any password is sent."""
import base64, hashlib, ipaddress, json, os, posixpath, re, secrets, socket, subprocess, time, urllib.parse
import hooks, places

MOST = 5
SFTP = 5                                                  # SFTPGo's filesystem provider
KEY_NAME = "konbi network folder"
ALLOWED = {h.strip().lower() for h in os.environ.get("DRIVE_NETWORK_HOSTS", "").split(",") if h.strip()}
HOST_RE = re.compile(r"^[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$|^[0-9a-fA-F:]{2,45}$")

class Error(Exception):
    def __init__(self, status, code): super().__init__(code); self.status, self.code = status, code

def _text(value, most, code, empty=False):
    v = str(value or "")
    if (not v and not empty) or len(v) > most or any(ord(c) < 32 for c in v): raise Error(400, code)
    return v

def wanted(body):
    """The request, checked and tidied."""
    name = _text(body.get("name"), 60, "bad name").strip()
    if not name or name.startswith((".", "~")) or "/" in name or "\\" in name: raise Error(400, "bad name")
    host = _text(body.get("host"), 253, "bad host").strip().lower()
    if not HOST_RE.match(host): raise Error(400, "bad host")
    try: port = int(body.get("port") or 22)
    except (TypeError, ValueError): raise Error(400, "bad port")
    if not 0 < port < 65536: raise Error(400, "bad port")
    user = _text(body.get("username"), 100, "bad username").strip()
    password = str(body.get("password") or "")
    key = str(body.get("private_key") or "").replace("\r\n", "\n").strip()
    if bool(password) == bool(key) or len(password) > 500: raise Error(400, "password or key")
    if key and (len(key) > 16000 or "PRIVATE KEY" not in key): raise Error(400, "bad key")
    remote = _text(body.get("remote") or "/", 500, "bad path")
    remote = posixpath.normpath("/" + remote.strip().lstrip("/"))
    return {"name": name, "host": host, "port": port, "username": user, "password": password, "private_key": key + "\n" if key else "",
            "passphrase": _text(body.get("passphrase"), 500, "bad key", empty=True), "remote": remote}

def address(host, port):
    """The address to read the host keys from. Refuses what isn't on the public internet."""
    try: found = [a[4][0] for a in socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)]
    except (OSError, UnicodeError): raise Error(400, "unreachable")
    if not found: raise Error(400, "unreachable")
    if f"{host}:{port}" not in ALLOWED and not all(public(a) for a in found): raise Error(400, "private address")
    return found[0]

def public(ip):
    a = ipaddress.ip_address(ip.split("%")[0])
    a = getattr(a, "ipv4_mapped", None) or a
    return a.is_global and not a.is_multicast

def fingerprints(ip, port):
    """The host keys' fingerprints (SHA256:...), as SFTPGo compares them."""
    try: done = subprocess.run(["ssh-keyscan", "-T", "8", "-p", str(port), "--", ip], capture_output=True, text=True, timeout=30)
    except subprocess.TimeoutExpired: raise Error(400, "unreachable")
    out = []
    for line in done.stdout.splitlines():
        parts = line.split()
        if len(parts) >= 3 and not line.startswith("#"):
            digest = hashlib.sha256(base64.b64decode(parts[2])).digest()
            out.append("SHA256:" + base64.b64encode(digest).decode().rstrip("="))
    if not out: raise Error(400, "unreachable")
    return sorted(set(out))

def attached(user):
    """The folders of an SFTPGo user that aren't a group's or a person's share: their network folders,
    and any an administrator attached."""
    return [f for f in (user or {}).get("virtual_folders") or [] if not places.kind_of(f["name"])]

def kept(uid):
    """(folders, permissions) to carry over when the sign-in hooks rewrite the user."""
    import connect
    status, user = connect.sftpgo("GET", f"/api/v2/users/{urllib.parse.quote(uid)}")
    if status == 404: return [], {}
    if status != 200: raise RuntimeError(f"get user: {status}")           # never drop folders unseen
    # By name and place only: the folder itself, with its address and secret, is not rewritten.
    # Their files are never the person's own space: quota 0 counts them apart (-1 would add a whole
    # remote disk to the person's quota at each recount, as Drive Sync's does every ten minutes).
    folders = [{"name": f["name"], "virtual_path": f["virtual_path"], "quota_size": 0, "quota_files": 0} for f in attached(user)]
    perms = user.get("permissions") or {}
    return folders, {f["virtual_path"]: perms.get(f["virtual_path"], ["*"]) for f in folders}

def _user(uid):
    import connect
    status, user = connect.sftpgo("GET", f"/api/v2/users/{urllib.parse.quote(uid)}")
    if status != 200: raise Error(404 if status == 404 else 502, "no drive" if status == 404 else "upstream")
    return user

def _save(user, folders, perms):
    import connect
    status, _ = connect.sftpgo("PUT", f"/api/v2/users/{urllib.parse.quote(user['username'])}",
                               {**user, "virtual_folders": folders, "permissions": perms})
    if status != 200: raise Error(502, "upstream")

def _mine(uid, folder): return folder.startswith(f"net-{uid}-") and re.fullmatch(r"[0-9a-f]{8}", folder[len(uid) + 5:]) is not None

def listing(uid):
    """[{id, name, path, host, port, username, remote, removable}] of the person's network folders."""
    import connect
    out = []
    for f in attached(_user(uid)):
        for _ in range(3):                                       # a busy file server (a recount) may answer late
            status, folder = connect.sftpgo("GET", f"/api/v2/folders/{urllib.parse.quote(f['name'])}")
            if status == 200 or status == 404: break
            time.sleep(1)
        if status == 404: continue
        if status != 200: raise Error(502, "upstream")           # never a list missing a folder: the page keeps what it had
        fs = (folder or {}).get("filesystem") or {}
        if fs.get("provider") != SFTP: continue
        c = fs.get("sftpconfig") or {}
        host, _, port = str(c.get("endpoint", "")).rpartition(":")
        mine = _mine(uid, f["name"])
        out.append({"id": f["name"], "name": posixpath.basename(f["virtual_path"]), "path": f["virtual_path"],
                    # An administrator's folder shows where it is, not how it signs in.
                    "host": host.strip("[]") if mine else "", "port": int(port) if mine and port.isdigit() else 0,
                    "username": c.get("username", "") if mine else "", "remote": c.get("prefix") or "/" if mine else "", "removable": mine})
    return sorted(out, key=lambda m: m["path"])

def add(uid, mail, body):
    """Attach a new network folder, after seeing that it opens. Returns {id, path, fingerprints}."""
    import connect
    w = wanted(body)
    path = "/" + w["name"]
    with places.lock:
        user = _user(uid)
        have = user.get("virtual_folders") or []
        if sum(_mine(uid, f["name"]) for f in have) >= MOST: raise Error(409, "too many")
        taken = {f["virtual_path"].lower() for f in have}
        if path.lower() in taken or os.path.lexists(f"{hooks.HOME_ROOT}/{uid}{path}"): raise Error(409, "exists")
    prints = fingerprints(address(w["host"], w["port"]), w["port"])
    secret = lambda value: {"status": "Plain", "payload": value} if value else {}
    folder = f"net-{uid}-{secrets.token_hex(4)}"
    host = f"[{w['host']}]" if ":" in w["host"] else w["host"]
    status, res = connect.sftpgo("POST", "/api/v2/folders", {
        "name": folder, "mapped_path": f"/tmp/{folder}", "description": f"Network folder of {uid}",
        "filesystem": {"provider": SFTP, "sftpconfig": {
            "endpoint": f"{host}:{w['port']}", "username": w["username"], "prefix": w["remote"], "fingerprints": prints,
            "password": secret(w["password"]), "private_key": secret(w["private_key"]), "key_passphrase": secret(w["passphrase"])}}})
    if status not in (200, 201):
        print(f"network folder of {uid}: refused by the file server ({status} {str((res or {}).get('error', ''))[:120]})", flush=True)
        raise Error(400, "bad key" if w["private_key"] else "bad request")
    try:
        with places.lock:
            user = _user(uid)
            _save(user, (user.get("virtual_folders") or []) + [{"name": folder, "virtual_path": path, "quota_size": 0, "quota_files": 0}],
                  {**(user.get("permissions") or {}), path: ["*"]})
        key = connect.issue_key(uid, mail, name=KEY_NAME)
        try: status, _ = connect.sftpgo("GET", f"/api/v2/user/dirs?{urllib.parse.urlencode({'path': path})}", key=key)
        finally: connect.revoke_keys(uid, KEY_NAME)
        if status != 200: raise Error(400, "refused")                      # the sign-in, or the folder asked for
    except Exception:
        _drop(uid, folder)
        raise
    return {"id": folder, "path": path, "fingerprints": prints}

def _drop(uid, folder):
    import connect
    with places.lock:
        user = _user(uid)
        gone = {f["virtual_path"] for f in user.get("virtual_folders") or [] if f["name"] == folder}
        if gone:
            _save(user, [f for f in user["virtual_folders"] if f["name"] != folder],
                  {k: v for k, v in (user.get("permissions") or {}).items() if k not in gone})
    connect.sftpgo("DELETE", f"/api/v2/folders/{urllib.parse.quote(folder)}")

def remove(uid, folder):
    """Take one of the person's own network folders away. Nothing is deleted on the other server."""
    if not _mine(uid, folder) or folder not in {f["name"] for f in _user(uid).get("virtual_folders") or []}:
        raise Error(404, "not found")
    _drop(uid, folder)
