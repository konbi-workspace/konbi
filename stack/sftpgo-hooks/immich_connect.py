""""Connect Photos": the Bulwark Photos plugin's key for one person's Immich account.

Same flow as Drive's (connect.py), served under https://photos.<domain>/konbi-connect/
(Caddy -> port 8002). Immich has no admin endpoint that makes an API key for another
user (checked on 3.4.2), so on Allow this service, with an Immich admin key limited to
adminUser.*:
  1. finds the person's Immich account by email, or creates it (storage label = uid);
  2. gives it a fresh random password, signs in with it, deletes the previous
     "Bulwark (konbi)" keys, creates one with only the plugin's permissions, signs out.
The password is never shown or kept: people sign in to Immich with Authelia (OIDC).
Who may connect: members of FILES_GROUP (the same people as Drive; SPEC 12.1 default).
"""
import html, json, os, secrets, urllib.error, urllib.parse, urllib.request

from hooks import lookup

IMMICH = os.environ.get("IMMICH_URL", "http://immich-server:2283").rstrip("/") + "/api"
ADMIN_KEY = os.environ.get("IMMICH_ADMIN_API_KEY", "")
KEY_NAME = "Bulwark (konbi)"
# What the Photos plugin needs (bulwark-immich SPEC 8): no admin*, apiKey*, session*, library*.
PERMISSIONS = [
    "asset.read", "asset.view", "asset.download", "asset.upload", "asset.update", "asset.delete", "asset.statistics",
    "album.create", "album.read", "album.update", "album.delete", "albumAsset.create", "albumAsset.delete",
    "albumUser.create", "albumUser.update", "albumUser.delete",
    "sharedLink.create", "sharedLink.read", "sharedLink.update", "sharedLink.delete",
    "person.read", "person.update", "person.merge", "memory.read", "map.read",
    "user.read", "server.about",
]

def immich(method, path, body=None, key=None, token=None):
    headers = {"Content-Type": "application/json"}
    if key: headers["x-api-key"] = key
    if token: headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(IMMICH + path, method=method, headers=headers,
                                 data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            raw = r.read(); return r.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as e:
        raw = e.read()
        try: return e.code, json.loads(raw)
        except ValueError: return e.code, None

def image(asset, key, size="preview", limit=10 * 1024 * 1024):
    """(bytes, content type) of a photo or video's preview (about 1440 px) or "thumbnail"
    (about 250 px), or None."""
    req = urllib.request.Request(f"{IMMICH}/assets/{urllib.parse.quote(asset, safe='')}/thumbnail?size={size}", headers={"x-api-key": key})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            raw = r.read(limit + 1); kind = r.headers.get_content_type()
    except urllib.error.HTTPError: return None
    return (raw, kind) if len(raw) <= limit and kind.startswith("image/") else None

def find_user(email):
    status, users = immich("GET", "/admin/users", key=ADMIN_KEY)
    if status != 200: raise RuntimeError(f"list users: {status}")
    return next((u for u in users if str(u.get("email", "")).lower() == email.lower()), None)

def as_user(user_id, email, act):
    """Sign in as the user with a one-time random password, run act(token), sign out."""
    password = secrets.token_urlsafe(32)
    status, _ = immich("PUT", f"/admin/users/{user_id}", {"password": password, "shouldChangePassword": False}, key=ADMIN_KEY)
    if status != 200: raise RuntimeError(f"set password: {status}")
    status, login = immich("POST", "/auth/login", {"email": email, "password": password})
    if status not in (200, 201): raise RuntimeError(f"sign in: {status}")
    token = login["accessToken"]
    try:
        return act(token)
    finally:
        immich("POST", "/auth/logout", token=token)

def drop_keys(token, name=KEY_NAME):
    status, keys = immich("GET", "/api-keys", token=token)
    for k in keys or []:
        if k.get("name") == name: immich("DELETE", f"/api-keys/{k['id']}", token=token)

class ImmichBackend:
    name = "Photos"
    public = os.environ.get("IMMICH_PUBLIC_ORIGIN", "").rstrip("/")
    port = 8002
    access_title = "No photos"
    def allowed(self, uid):
        info = lookup(uid)
        return info if info and info[2] and info[1] else None
    def no_access(self, uid):
        return f"The account <b>{html.escape(uid)}</b> can't use Photos. Ask your administrator."
    def what(self, uid):
        return (f"Bulwark Mail will be able to see, add, organise and share the photos and videos of "
                f"<b>{html.escape(uid)}</b> in Photos (Immich).")
    def issue(self, uid, info, name=KEY_NAME, permissions=None):
        email, name = info[1], (info[4] if len(info) > 4 else uid)
        user = find_user(email)
        if not user:
            status, user = immich("POST", "/admin/users", {"email": email, "name": name, "password": secrets.token_urlsafe(32),
                                                         "shouldChangePassword": False, "storageLabel": uid}, key=ADMIN_KEY)
            if status not in (200, 201): raise RuntimeError(f"create user: {status} {user}")
        def make(token):
            drop_keys(token, name)
            status, made = immich("POST", "/api-keys", {"name": name, "permissions": permissions or PERMISSIONS}, token=token)
            if status not in (200, 201) or not made.get("secret"): raise RuntimeError(f"create key: {status}")
            return made["secret"]
        return as_user(user["id"], email, make)
    def revoke(self, headers):
        key = headers.get("x-api-key") or headers.get("X-Api-Key") or ""
        if not key: return 400, {"error": "no key"}
        status, me = immich("GET", "/users/me", key=key)           # proves the caller holds the key
        if status != 200 or not me: return 401, {"error": "key not valid"}
        as_user(me["id"], me["email"], lambda tok: drop_keys(tok, KEY_NAME))
        return 200, {"revoked": True}
