"""SFTPGo's admin API, and the Drive plugin's key for one person (provision.py)."""
import json, os, secrets, time, urllib.error, urllib.request

from hooks import user_object

SFTPGO = os.environ.get("SFTPGO_URL", "http://sftpgo:8080")
ADMIN_USER = os.environ.get("SFTPGO_ADMIN_USER", "admin")
ADMIN_PW = os.environ["SFTPGO_ADMIN_PASSWORD"]
PUBLIC = os.environ["PUBLIC_ORIGIN"].rstrip("/")          # https://files.<domain>
KEY_NAME = "Bulwark Mail"

_token = {"value": "", "until": 0}

# ── SFTPGo admin API ────────────────────────────────────────────────
def admin_token():
    if time.time() < _token["until"]:
        return _token["value"]
    req = urllib.request.Request(f"{SFTPGO}/api/v2/token")
    req.add_header("Authorization", "Basic " + __import__("base64").b64encode(f"{ADMIN_USER}:{ADMIN_PW}".encode()).decode())
    data = json.load(urllib.request.urlopen(req, timeout=10))
    _token.update(value=data["access_token"], until=time.time() + 600)
    return _token["value"]

def sftpgo(method, path, body=None, auth="admin", key=None):
    headers = {"Content-Type": "application/json"}
    if key: headers["X-SFTPGO-API-KEY"] = key
    else: headers["Authorization"] = f"Bearer {admin_token()}"
    req = urllib.request.Request(SFTPGO + path, method=method, headers=headers,
                                 data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            raw = r.read(); return r.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as e:
        raw = e.read()
        try: return e.code, json.loads(raw)
        except ValueError: return e.code, None

def revoke_keys(uid, name):
    """Delete uid's keys of that name."""
    _, keys = sftpgo("GET", "/api/v2/apikeys?limit=500")
    for k in keys or []:
        if k.get("user") == uid and str(k.get("name", "")) == name:
            sftpgo("DELETE", f"/api/v2/apikeys/{k['id']}")

def issue_key(uid, mail, name=KEY_NAME):
    """A fresh user-scope key for uid named `name` (replacing that name's old keys);
    the user is created or allowed API keys first. Each plugin has its own name, so
    Drive's key and Photos' key to SFTPGo don't replace each other."""
    status, user = sftpgo("GET", f"/api/v2/users/{uid}")
    if status == 404:
        new = user_object(uid, mail)
        new["password"] = secrets.token_urlsafe(32)   # unused: passwords are checked by the auth hook
        status, user = sftpgo("POST", "/api/v2/users", new)
        if status not in (200, 201): raise RuntimeError(f"create user: {status} {user}")
    elif status == 200 and not user.get("filters", {}).get("allow_api_key_auth"):
        user.setdefault("filters", {})["allow_api_key_auth"] = True
        sftpgo("PUT", f"/api/v2/users/{uid}", user)
    elif status != 200:
        raise RuntimeError(f"get user: {status}")
    revoke_keys(uid, name)
    status, res = sftpgo("POST", "/api/v2/apikeys", {"name": name, "scope": 2, "user": uid,
                                                     "description": "bulwark-sftpgo, issued " + time.strftime("%Y-%m-%d")})
    if status not in (200, 201) or not res or not res.get("key"): raise RuntimeError(f"create key: {status}")
    return res["key"]
