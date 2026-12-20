"""Second factors, as Authelia holds them (bulwark-admin, Administration > Second factor).

Authelia has no API for this: its SQLite database is read and written directly (volume
authelia-data at /authelia; Authelia runs as the same user, PUID in compose.yaml). Only
names, dates and counts are read, never a secret. A reset deletes a person's authenticator
app and security keys: at their next sign-in Authelia has them set one up again, with a code
sent by mail.
"""
import os, sqlite3

DB = os.environ.get("AUTHELIA_DB", "/authelia/db.sqlite3")

def _connect(write=False):
    if not os.path.exists(DB): raise FileNotFoundError(DB)
    mode = "rw" if write else "ro"
    return sqlite3.connect(f"file:{DB}?mode={mode}", uri=True, timeout=10)

def _day(value):
    return str(value)[:19].replace(" ", "T") + "Z" if value else None

def last_sign_ins():
    """{uid: ISO time of their last password sign-in}, from Authelia's log (successful first factors only);
    {} when the database can't be read."""
    try:
        with _connect() as c:
            return {u: _day(t) for u, t in c.execute("SELECT username, MAX(time) FROM authentication_logs WHERE successful = 1 AND auth_type = '1FA' AND username != '' GROUP BY username")}
    except Exception: return {}

def factors():
    """{uid: {"app": {"since", "lastUsed"} | None, "keys": n, "keysLastUsed"}} for everyone with one."""
    out = {}
    with _connect() as c:
        for uid, created, used in c.execute("SELECT username, created_at, last_used_at FROM totp_configurations"):
            out.setdefault(uid, {"app": None, "keys": 0, "keysLastUsed": None})["app"] = {"since": _day(created), "lastUsed": _day(used)}
        for uid, n, used in c.execute("SELECT username, COUNT(*), MAX(last_used_at) FROM webauthn_credentials GROUP BY username"):
            f = out.setdefault(uid, {"app": None, "keys": 0, "keysLastUsed": None})
            f["keys"], f["keysLastUsed"] = n, _day(used)
    return out

def reset(uid):
    """Delete the person's authenticator app and security keys; True when there was one."""
    with _connect(write=True) as c:
        n = c.execute("DELETE FROM totp_configurations WHERE username = ?", (uid,)).rowcount
        n += c.execute("DELETE FROM webauthn_credentials WHERE username = ?", (uid,)).rowcount
        c.execute("DELETE FROM user_preferences WHERE username = ?", (uid,))
    return n > 0
