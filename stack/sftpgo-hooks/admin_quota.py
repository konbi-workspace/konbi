"""One space for each person, shared by mail, Drive and Photos (Admin, SPEC "Space").

Each server keeps its own limit and knows nothing of the others. So every few minutes the
limit of each is set to what the person already holds there plus what is left of the total
(total minus all they hold). Nobody can pass the total by more than they add between two
rounds. Mail is not measured yet (Stalwart is left alone: no account of ours may read or set
its quotas), so only Drive and Photos count.

The Drive limit is also written to limits.json in the state volume: sftpgo-hooks keeps it
when SFTPGo asks it for the user at each sign-in (hooks.py user_object)."""
import json, os, threading, time

GB = 1024 ** 3
LIMITS = os.path.join(os.environ.get("ADMIN_STATE_DIR", "/admin-state"), "limits.json")
_lock = threading.Lock()

class Servers:
    """Usage and limits at SFTPGo (Drive) and Immich (Photos). Lazy: tests replace it."""
    def usage(self, uid, mail):
        out = {}
        import connect
        status, user = connect.sftpgo("GET", f"/api/v2/users/{uid}")
        if status == 200: out["drive"] = int(user.get("used_quota_size") or 0)
        if os.environ.get("IMMICH_URL"):
            import immich_connect as im
            u = im.find_user(mail)
            if u: out["photos"] = int(u.get("quotaUsageInBytes") or 0)
        return out

    def set_limits(self, uid, mail, drive=None, photos=None):
        if drive is not None:
            import connect
            status, user = connect.sftpgo("GET", f"/api/v2/users/{uid}")
            if status == 200 and int(user.get("quota_size") or 0) != drive:
                user["quota_size"] = drive
                st, _ = connect.sftpgo("PUT", f"/api/v2/users/{uid}", user)
                if st not in (200, 201): raise RuntimeError(f"SFTPGo quota: {st}")
        if photos is not None and os.environ.get("IMMICH_URL"):
            import immich_connect as im
            u = im.find_user(mail)
            if u and int(u.get("quotaSizeInBytes") or 0) != photos:
                st, _ = im.immich("PUT", f"/admin/users/{u['id']}", {"quotaSizeInBytes": photos}, key=im.ADMIN_KEY)
                if st != 200: raise RuntimeError(f"Immich quota: {st}")

def plan(total_gb, used):
    """The limits to set, in bytes, for a person with `used` bytes held per service."""
    total = int(float(total_gb) * GB)
    free = max(0, total - sum(used.values()))
    return {k: used[k] + free for k in ("drive", "photos") if k in used}, free

def sync_person(servers, uid, mail, total_gb):
    """Measure, then set the limits. Returns {used: {...}, free: bytes}."""
    used = servers.usage(uid, mail)
    limits, free = plan(total_gb, used)
    servers.set_limits(uid, mail, drive=limits.get("drive"), photos=limits.get("photos"))
    write_limit(uid, limits.get("drive"), used.get("photos"))
    return {"used": used, "free": free, "at": time.strftime("%Y-%m-%d %H:%M", time.gmtime())}

def write_limit(uid, drive, photos=None):
    """What sftpgo-hooks reads: the Drive limit of each person it has been told about, and
    what Photos held then (usage.py)."""
    with _lock:
        try:
            with open(LIMITS) as f: data = json.load(f)
        except (OSError, ValueError): data = {}
        if drive is None: data.pop(uid, None)
        else: data[uid] = {"drive": int(drive), **({} if photos is None else {"photos": int(photos)})}
        os.makedirs(os.path.dirname(LIMITS), exist_ok=True)
        tmp = LIMITS + ".tmp"
        with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o644), "w") as f: json.dump(data, f)
        os.replace(tmp, LIMITS)
