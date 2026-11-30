"""Tasks (bulwark-vikunja): Vikunja accounts and keys, without Vikunja's licensed admin API.

- Accounts: every LLDAP person with a mail address is registered through /register on the
  internal address (no public route), username = uid. Their random password is kept in
  STATE_DIR/vikunja.json (0600): it's how a new key is issued later (sign in, make a token).
- Keys (provision.py "tasks/vikunja"): sign in as the person, drop the old "Bulwark (konbi)"
  token, create one with every permission the plugin uses.
- Team "konbi" (owned by the service account konbi-tasks): everyone, so the assignee search
  finds anyone in the organisation.
- Someone loses their mail address or leaves LLDAP: their tokens go and their password
  changes (account disabled, tasks kept). Back: a new password, keys again on demand.
"""
import base64, json, os, secrets, threading, time, urllib.request, urllib.error
from ldap3 import Server, Connection, SUBTREE

import hooks

URL = os.environ.get("VIKUNJA_URL", "http://vikunja:3456").rstrip("/")
ORIGIN = URL                      # what Bulwark's proxy calls (in PLUGIN_PROXY_PRIVATE_ORIGINS)
STATE = os.path.join(os.environ.get("STATE_DIR", "/state"), "vikunja.json")
KEY_NAME = "Bulwark (konbi)"
SERVICE = "konbi-tasks"
TEAM = "konbi"
SECONDS = int(os.environ.get("VIKUNJA_SYNC_SECONDS", "300"))
SKIP = {"admin", "sftpgo", "stalwart", "authelia", "tasks-mail", "mail-sorter", "webmail-signin", "konbi-projects", SERVICE}
# Permission groups the plugin doesn't need.
UNUSED = {"migration", "mcp", "webhooks", "projects_webhooks", "feeds"}
_lock = threading.Lock()

def vk(method, path, body=None, token=None):
    req = urllib.request.Request(URL + "/api/v1" + path, method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Content-Type": "application/json", **({"Authorization": "Bearer " + token} if token else {})})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            raw = r.read(); return r.status, json.loads(raw) if raw else None
    except urllib.error.HTTPError as e:
        raw = e.read()
        try: return e.code, json.loads(raw)
        except Exception: return e.code, None

def load():
    try:
        with open(STATE) as f: return json.load(f)
    except FileNotFoundError: return {}

def save(state):
    tmp = STATE + ".tmp"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f: json.dump(state, f)
    os.replace(tmp, STATE)

def ensure_account(uid, mail, state):
    """Registers uid once; returns its password (None if Vikunja has it but we don't)."""
    if uid in state: return state[uid]
    pw = secrets.token_urlsafe(30)
    status, res = vk("POST", "/register", {"username": uid, "email": mail, "password": pw})
    if status == 200:
        state[uid] = pw; save(state); print(f"tasks account {uid}: created", flush=True); return pw
    print(f"tasks account {uid}: can't register ({status} {res and res.get('message')})", flush=True)
    return None

class SignInError(RuntimeError):
    def __init__(self, uid, status): super().__init__(f"sign in {uid}: {status}"); self.status = status

def login(uid, pw):
    status, res = vk("POST", "/login", {"username": uid, "password": pw, "long_token": False})
    if status != 200: raise SignInError(uid, status)
    return res["token"]

SESSION_SECONDS = 300
_sessions = {}                                    # uid -> (password, token, until)

def token_expiry(jwt):
    try:
        part = jwt.split(".")[1]
        return float(json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)))["exp"])
    except (IndexError, KeyError, ValueError, TypeError): return 0

def session(uid, pw):
    """A signed-in token for uid, reused for a few minutes: Vikunja refuses (429) frequent
    sign-ins from one address, and every project page needs one."""
    hit = _sessions.get(uid)
    if hit and hit[0] == pw and hit[2] > time.time(): return hit[1]
    jwt = login(uid, pw)
    _sessions[uid] = (pw, jwt, min(time.time() + SESSION_SECONDS, token_expiry(jwt) - 30))
    return jwt

def permissions(jwt):
    status, routes = vk("GET", "/routes", token=jwt)
    if status != 200: raise RuntimeError(f"routes: {status}")
    return {k: sorted(v) for k, v in routes.items() if isinstance(v, dict) and k not in UNUSED}

def drop_tokens(jwt, title=None):
    status, tokens = vk("GET", "/tokens", token=jwt)
    for t in tokens or []:
        if title is None or t.get("title") == title: vk("DELETE", f"/tokens/{t['id']}", token=jwt)

def issue(uid, info):
    """provision.py: a fresh key for uid (info from hooks.lookup)."""
    with _lock:
        state = load()
        pw = ensure_account(uid, info[1], state)
        set_profile(uid, info[4], state)
        if not pw: raise RuntimeError("no account")
        jwt = login(uid, pw)
        drop_tokens(jwt, KEY_NAME)
        status, tok = vk("PUT", "/tokens", {"title": KEY_NAME, "expires_at": "2099-12-31T00:00:00Z", "permissions": permissions(jwt)}, token=jwt)
        if status not in (200, 201): raise RuntimeError(f"token: {status} {tok and tok.get('message')}")
        return tok["token"]

def people():
    """{uid: (mail, display name)} for every LLDAP person with a mail address."""
    out = {}
    with Connection(Server(hooks.LDAP_URL), hooks.BIND_DN, hooks.BIND_PW, auto_bind=True) as c:
        c.search(f"ou=people,{hooks.BASE_DN}", "(objectClass=person)", SUBTREE, attributes=["uid", "mail", "cn"])
        for e in c.entries:
            uid = str(e.uid)
            if uid in SKIP or uid.startswith("lldap_") or "mail" not in e or not str(e.mail): continue
            out[uid] = (str(e.mail), str(e.cn) if "cn" in e and str(e.cn) else uid)
    return out

def set_profile(uid, name, state):
    """Display name from LLDAP; findable by name and mail; reminder mails on."""
    if state.get(f"{uid}:name") == name or uid not in state: return
    jwt = login(uid, state[uid])
    status, me = vk("GET", "/user", token=jwt)
    settings = dict((me or {}).get("settings") or {})
    settings.update({"name": name, "discoverable_by_name": True, "discoverable_by_email": True,
                     "email_reminders_enabled": True, "overdue_tasks_reminders_enabled": True})
    status, _ = vk("POST", "/user/settings/general", settings, token=jwt)
    if status == 200: state[f"{uid}:name"] = name; save(state); print(f"tasks account {uid}: name set", flush=True)
    else: print(f"tasks account {uid}: name not set ({status})", flush=True)

def service_jwt(state):
    pw = ensure_account(SERVICE, f"{SERVICE}@konbi.local", state)
    return session(SERVICE, pw)

def ensure_team(jwt, members):
    status, teams = vk("GET", "/teams", token=jwt)
    team = next((t for t in teams or [] if t.get("name") == TEAM), None)
    if not team:
        status, team = vk("PUT", "/teams", {"name": TEAM, "description": "Everyone in konbi (kept by konbi)"}, token=jwt)
        if status not in (200, 201): raise RuntimeError(f"team: {status}")
        status, team = vk("GET", f"/teams/{team['id']}", token=jwt)
    have = {m["username"] for m in team.get("members") or []}
    for uid in sorted(set(members) - have):
        status, _ = vk("PUT", f"/teams/{team['id']}/members", {"username": uid}, token=jwt)
        print(f"tasks team: added {uid} ({status})", flush=True)
    for m in team.get("members") or []:
        if m["username"] not in members and m["username"] != SERVICE:
            status, _ = vk("DELETE", f"/teams/{team['id']}/members/{m['username']}", token=jwt)
            print(f"tasks team: removed {m['username']} ({status})", flush=True)

def disable(uid, state):
    """Tokens gone, password changed; the account and its tasks stay."""
    pw = state.get(uid)
    if not pw or state.get(f"{uid}:disabled"): return
    try: jwt = login(uid, pw)
    except SignInError as e:
        if e.status != 412: raise                     # 412: never confirmed, nobody can sign in
        state[f"{uid}:disabled"] = True; save(state); return
    _sessions.pop(uid, None)
    drop_tokens(jwt)
    new = secrets.token_urlsafe(30)
    status, _ = vk("POST", "/user/password", {"old_password": pw, "new_password": new}, token=jwt)
    if status == 200:
        state[uid] = new; state[f"{uid}:disabled"] = True; save(state)
        print(f"tasks account {uid}: disabled", flush=True)

def sync_once():
    with _lock:
        state = load()
        everyone = people()
        if not everyone: return                       # LDAP hiccup: change nothing
        for uid, (mail, name) in everyone.items():
            ensure_account(uid, mail, state)
            set_profile(uid, name, state)
            if state.pop(f"{uid}:disabled", None): save(state); print(f"tasks account {uid}: enabled again", flush=True)
        ensure_team(service_jwt(state), [u for u in everyone if u in state])
        for uid in [k for k in state if ":" not in k and k != SERVICE and k not in everyone]:
            try: disable(uid, state)
            except Exception as e: print(f"tasks account {uid}: not disabled: {e}", flush=True)   # the others still are

def loop():
    time.sleep(15)
    while True:
        try: sync_once()
        except Exception as e: print(f"tasks sync: {e}", flush=True)
        time.sleep(SECONDS)
