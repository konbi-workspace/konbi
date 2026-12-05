"""What a person's Drive holds and may hold (drive_service.py: GET /drive/usage), for the
bar under Drive's list. SFTPGo doesn't tell a person's own key, so it is asked here.

Bytes and files are SFTPGo's own counts: their files and what they put in shared folders,
not network folders. A limit of 0 means none. Where Admin gives one space shared with
Photos (admin_quota.py), `photos` is what Photos held at its last measure: the Drive limit
is what that leaves."""
import json, urllib.parse
import admin_quota

class Error(Exception):
    def __init__(self, status, code): super().__init__(code); self.status, self.code = status, code

def photos(uid):
    try:
        with open(admin_quota.LIMITS) as f: v = json.load(f).get(uid, {}).get("photos")
    except (OSError, ValueError): return None
    return v if isinstance(v, int) and v >= 0 else None

def of(uid):
    import connect
    status, user = connect.sftpgo("GET", f"/api/v2/users/{urllib.parse.quote(uid)}")
    if status != 200: raise Error(404 if status == 404 else 502, "no drive" if status == 404 else "upstream")
    n = lambda key: max(0, int(user.get(key) or 0))
    out = {"used": n("used_quota_size"), "quota": n("quota_size"), "files": n("used_quota_files"), "max_files": n("quota_files")}
    held = photos(uid)
    if held is not None: out["photos"] = held
    return out
