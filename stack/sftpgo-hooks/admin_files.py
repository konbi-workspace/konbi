"""The file server, as Home > Administration > File server shows it (bulwark-admin).

SFTPGo's admin REST API (connect.sftpgo, the admin account), for a small team's administrator:
who is connected now (and a way to cut someone off), each person's space, the shared folders,
the network folders with a test that says whether their server answers (a tunnel can stay open
with nobody behind it: the test waits for the SSH greeting, not only the connection), and the
addresses the defender watches or bans. Accounts and their folders are made from the directory
(hooks.py); nothing here changes them. SFTPGo's free edition has no Enterprise options.
"""
import socket, time, urllib.parse

SFTP = 5                                       # SFTPGo's filesystem provider for SFTP
TEST_SECONDS = 6

class Error(Exception):
    def __init__(self, code, status=400):
        super().__init__(code); self.code, self.status = code, status

def _sftpgo(method, path, body=None):
    import connect
    status, answer = connect.sftpgo(method, path, body)
    if status == 404: raise Error("not found", 404)
    if status >= 400 or status == 0: raise Error("file server", 502)
    return answer

def _ms(v):
    try: return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(int(v) / 1000)) if v else None
    except (TypeError, ValueError): return None

def connections(call=_sftpgo):
    out = []
    for c in call("GET", "/api/v2/connections") or []:
        transfers = [{"kind": "upload" if t.get("operation_type") == "upload" else "download", "path": t.get("path", ""), "size": t.get("size") or 0}
                     for t in c.get("active_transfers") or []]
        out.append({"id": c.get("connection_id"), "user": c.get("username", ""), "protocol": c.get("protocol", ""),
                    "since": _ms(c.get("connection_time")), "last": _ms(c.get("last_activity")), "from": c.get("remote_address", ""),
                    "transfers": transfers})
    return sorted(out, key=lambda c: (c["user"], c["since"] or ""))

def disconnect(cid, call=_sftpgo):
    call("DELETE", f"/api/v2/connections/{urllib.parse.quote(cid, safe='')}")

def _users(call):
    users, offset = [], 0
    while True:
        page = call("GET", f"/api/v2/users?limit=100&offset={offset}") or []
        users += page; offset += len(page)
        if len(page) < 100: return users

def space(call=_sftpgo):
    return sorted(({"user": u.get("username"), "email": u.get("email") or "", "used": int(u.get("used_quota_size") or 0),
                    "limit": int(u.get("quota_size") or 0), "enabled": u.get("status") == 1, "last": _ms(u.get("last_login"))}
                   for u in _users(call)), key=lambda u: -u["used"])

def _folders(call):
    folders, offset = [], 0
    while True:
        page = call("GET", f"/api/v2/folders?limit=100&offset={offset}") or []
        folders += page; offset += len(page)
        if len(page) < 100: return folders

def _endpoint(f): return ((f.get("filesystem") or {}).get("sftpconfig") or {}).get("endpoint", "")

def folders(call=_sftpgo):
    """{network: [...], shared: [...]}: a network folder is on another SFTP server."""
    network, shared = [], []
    seen = {}                                     # the name each folder has in Drive: its place in someone's files
    for u in _users(call):
        for v in u.get("virtual_folders") or []:
            seen.setdefault(v.get("name"), v.get("virtual_path", "").rstrip("/").rsplit("/", 1)[-1])
    for f in _folders(call):
        fs = f.get("filesystem") or {}
        one = {"name": f.get("name"), "description": f.get("description") or "", "title": seen.get(f.get("name")) or f.get("description") or f.get("name"), "users": sorted(f.get("users") or []),
               "used": int(f.get("used_quota_size") or 0)}
        if fs.get("provider") == SFTP:
            network.append({**one, "endpoint": _endpoint(f), "account": (fs.get("sftpconfig") or {}).get("username", "")})
        else: shared.append(one)
    return {"network": sorted(network, key=lambda f: f["name"]), "shared": sorted(shared, key=lambda f: f["name"])}

def greeting(endpoint, seconds=TEST_SECONDS, connect=socket.create_connection):
    """Whether an SFTP server answers at host:port: {ok, ms} or {ok: False, why}. Waits for its
    SSH greeting, since an open tunnel takes the connection even with nobody behind it."""
    host, _, port = endpoint.rpartition(":")
    if not host or not port.isdigit(): return {"ok": False, "why": "bad address"}
    started = time.monotonic()
    try:
        with connect((host.strip("[]"), int(port)), timeout=seconds) as s:
            s.settimeout(max(0.5, seconds - (time.monotonic() - started)))
            first = s.recv(64)
    except socket.timeout: return {"ok": False, "why": "silent"}
    except OSError: return {"ok": False, "why": "refused"}
    if not first.startswith(b"SSH-"): return {"ok": False, "why": "silent" if not first else "not sftp"}
    return {"ok": True, "ms": int((time.monotonic() - started) * 1000)}

def test(name, call=_sftpgo, probe=greeting):
    f = call("GET", f"/api/v2/folders/{urllib.parse.quote(name, safe='')}")
    if (f.get("filesystem") or {}).get("provider") != SFTP: raise Error("not a network folder")
    return probe(_endpoint(f))

def blocked(call=_sftpgo):
    """The addresses the defender watches (a score) or bans (until when)."""
    return sorted(({"id": h.get("id"), "ip": h.get("ip"), "score": h.get("score") or 0, "until": h.get("ban_time") or None}
                   for h in call("GET", "/api/v2/defender/hosts") or []), key=lambda h: (h["until"] is None, h["ip"] or ""))

def unblock(hid, call=_sftpgo):
    if not all(c in "0123456789abcdef" for c in hid) or not hid: raise Error("not found", 404)
    call("DELETE", f"/api/v2/defender/hosts/{hid}")

def route(m, p, body, call=_sftpgo, probe=greeting):
    """admin_service's /admin/files/<p...>."""
    if any(len(x) > 200 or "/" in x for x in p): raise Error("not found", 404)
    if m == "GET" and p == ["connections"]: return connections(call)
    if m == "DELETE" and len(p) == 2 and p[0] == "connections": disconnect(p[1], call); return {"ok": True}
    if m == "GET" and p == ["space"]: return space(call)
    if m == "GET" and p == ["folders"]: return folders(call)
    if m == "POST" and len(p) == 3 and p[0] == "folders" and p[2] == "test": return test(urllib.parse.unquote(p[1]), call, probe)
    if m == "GET" and p == ["blocked"]: return blocked(call)
    if m == "DELETE" and len(p) == 2 and p[0] == "blocked": unblock(p[1], call); return {"ok": True}
    raise Error("not found", 404)
