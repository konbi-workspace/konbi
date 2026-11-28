"""Chat (Chatto): accounts, tokens and live-update tickets (bulwark-chatto SPEC 5 and 6.3).

LLDAP stays the only place people are managed. Everyone in CHAT_GROUP gets a Chatto
account, made in advance through Chatto's operator socket; leaving the group deactivates
it. Passwords are random, set once (changing one ends the person's sessions) and kept in
STATE_DIR/chat.json (0600). Bulwark's plugin proxy gets access tokens through
provision.py ("chat/api", asked again when Chatto answers 401), so the browser never
sees one.

Chatto's own apps sign in with Authelia (SPEC 5.3). Each account is linked to Authelia's
identifier for the person: this lists the members in CHAT_SUBJECTS_DIR, and chat-subjects
(chat/subjects.sh) answers with the identifiers.

Port 8005, internal network only:
  POST /ticket   Authorization: Bearer <the person's "chat/service" key>  -> {ticket}
  POST /redeem   X-Relay-Secret, {ticket} -> {token}    chat-relay only; a ticket works once
"""
import hashlib, hmac, http.client, json, os, re, secrets, socket, threading, time, urllib.error, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from ldap3 import Connection, SUBTREE
import hooks

URL = os.environ.get("CHAT_URL", "").rstrip("/")
SOCKET = os.environ.get("CHAT_OPERATOR_SOCKET", "/run/chat-op/operator.sock")
ORIGIN = os.environ.get("CHAT_SERVICE_ORIGIN", "http://sftpgo-hooks:8005")
GROUP = os.environ.get("CHAT_GROUP", "konbi")
ADMIN_GROUP = "lldap_admin"
SERVICE = "konbi-service"                 # Chatto-only account that deactivates people
RELAY_SECRET = os.environ.get("CHAT_RELAY_SECRET", "")
STATE = os.path.join(os.environ.get("STATE_DIR", "/state"), "chat.json")
SECONDS = int(os.environ.get("CHAT_SYNC_SECONDS", "300"))
TICKET_SECONDS = 30
MAX_TICKETS = 20                          # unused tickets a person may hold
PROVIDER = os.environ.get("CHAT_OIDC_PROVIDER", "")      # Authelia's id in Chatto; "" = no linking
SUBJECTS = os.environ.get("CHAT_SUBJECTS_DIR", "/run/chat-subjects")
EARLY = 60                                # a token is renewed this long before it expires
LIVE = 600                                # a live connection starts with at least this much left

_lock = threading.RLock()
_tickets = {}                             # sha256(ticket) -> (uid, expiry)

class Error(Exception):
    def __init__(self, message, status=502):
        super().__init__(message); self.status = status

def _hash(value):
    return hashlib.sha256(value.encode()).hexdigest()

# ---- state ----
def load():
    try:
        with open(STATE) as f: state = json.load(f)
    except FileNotFoundError: state = {}                   # any other trouble: stop, don't start over
    state.setdefault("people", {}); state.setdefault("keys", {})
    return state

def save(state):
    tmp = STATE + ".tmp"
    with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f: json.dump(state, f)
    os.replace(tmp, STATE)

# ---- Chatto ----
class _Unix(http.client.HTTPConnection):
    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX); self.sock.settimeout(20); self.sock.connect(SOCKET)

def _json(raw):
    try: return json.loads(raw or b"{}")
    except ValueError: return {}

def operator(method, body):
    """A call on the operator socket (root over accounts)."""
    c = _Unix("localhost", timeout=20)
    try:
        c.request("POST", f"/api/connect/chatto.operator.v1.OperatorUserService/{method}", json.dumps(body),
                  {"Content-Type": "application/json", "Connect-Protocol-Version": "1"})
        r = c.getresponse(); data = _json(r.read())
    finally: c.close()
    if r.status != 200: raise Error(f"operator {method}: {r.status} {data.get('code')} {data.get('message')}")
    return data

def api(path, body, token=None):
    """(status, answer) of a call to Chatto's public API."""
    headers = {"Content-Type": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})}
    req = urllib.request.Request(URL + path, json.dumps(body).encode(), headers)
    try:
        with urllib.request.urlopen(req, timeout=20) as r: return r.status, _json(r.read())
    except urllib.error.HTTPError as e: return e.code, _json(e.read())

def find_user(login):
    found = operator("ListUsers", {"search": login}).get("users") or []
    return next((m["user"] for m in found if m.get("user", {}).get("login") == login), None)

# ---- accounts ----
def ensure_account(uid, mail, name, state):
    """The person's record; creates the Chatto account, or takes over one without a record."""
    if uid in state["people"]: return state["people"][uid]
    password = secrets.token_urlsafe(30)
    user = find_user(uid)
    if user: operator("SetUserPassword", {"userId": user["id"], "password": password})
    else:
        user = operator("CreateUser", {"login": uid, "displayName": name[:80], "password": password,
                                       "verifiedEmail": mail})["member"]["user"]
    rec = state["people"][uid] = {"id": user["id"], "password": password, "name": user.get("displayName", ""),
                                  "admin": False, "active": True}
    save(state); print(f"chat account {uid}: ready", flush=True)
    return rec

def _reset(uid, state):
    """A new password for the person's account; drops the record when the account is gone."""
    rec = state["people"][uid]; user = find_user(uid)
    if not user:
        del state["people"][uid]; save(state)
        raise Error("account is gone, made again at the next request")
    if rec["id"] != user["id"]: rec.pop("subject", None)  # another account now: link it again
    rec.update(id=user["id"], password=secrets.token_urlsafe(30))
    operator("SetUserPassword", {"userId": user["id"], "password": rec["password"]})
    save(state); print(f"chat account {uid}: password set again", flush=True)
    return rec

def set_name(rec, name, state):
    if rec.get("name") == name[:80]: return
    operator("UpdateUser", {"userId": rec["id"], "displayName": name[:80]})
    rec["name"] = name[:80]; save(state)

def set_admin(uid, rec, admin, state):
    if rec.get("admin") == admin: return
    operator("AssignRole" if admin else "RevokeRole", {"userId": rec["id"], "roleName": "admin"})
    rec["admin"] = admin; save(state); print(f"chat account {uid}: admin {'on' if admin else 'off'}", flush=True)

# ---- Authelia sign-in ----
def parse_subjects(text):
    """{username: identifier} from `authelia storage user identifiers export`: the public
    OpenID identifiers (no sector), which is the "sub" Chatto receives."""
    entries = [{}]
    for line in text.splitlines():
        line = line.strip()
        if line.startswith("- "): entries.append({}); line = line[2:]
        key, colon, value = line.partition(":")
        if colon: entries[-1][key] = value.strip().strip("\"'")
    return {e["username"]: e["identifier"] for e in entries
            if e.get("service") == "openid" and e.get("sector_id") == "" and e.get("username") and e.get("identifier")}

def share_members(uids):
    """The list chat-subjects makes identifiers for; names it couldn't take are left out."""
    path = os.path.join(SUBJECTS, "members")
    with open(path + ".tmp", "w") as f: f.write(",".join(sorted(u for u in uids if re.fullmatch(r"[A-Za-z0-9._@-]+", u))))
    os.chmod(path + ".tmp", 0o644); os.replace(path + ".tmp", path)

def subjects():
    try:
        with open(os.path.join(SUBJECTS, "identifiers.yml")) as f: return parse_subjects(f.read())
    except FileNotFoundError: return {}                     # not exported yet

def link(uid, rec, subject, state):
    """Lets the person's Authelia sign-in open their account. Chatto never moves an identity
    that belongs to another account."""
    if not subject or rec.get("subject") == subject: return
    operator("LinkUserExternalIdentity", {"userId": rec["id"], "providerId": PROVIDER, "subject": subject})
    rec["subject"] = subject; save(state); print(f"chat account {uid}: linked to Authelia", flush=True)

# ---- tokens ----
def _keep(rec, token, refresh, seconds, state):
    rec.update(token=token, refresh=refresh, expires=int(time.time()) + int(seconds)); save(state)
    return token

def access_token(uid, state, left=EARLY):
    """A token of the person that Chatto accepts now: the kept one, a renewed one, or a new sign-in."""
    rec = state["people"][uid]
    if rec.get("token") and rec.get("expires", 0) - time.time() > left:
        status, _ = api("/api/connect/chatto.api.v1.ViewerService/GetViewer", {}, rec["token"])
        if status == 200: return rec["token"]
        if status != 401: raise Error(f"viewer: {status}")
    if rec.get("refresh"):
        status, d = api("/oauth/token", {"grant_type": "refresh_token", "refresh_token": rec["refresh"]})
        if status == 200: return _keep(rec, d["access_token"], d["refresh_token"], d["expires_in"], state)
    status, d = api("/auth/login", {"login": uid, "password": rec["password"]})
    if status == 401:
        # Changed from outside (an admin can in Chatto), or the account was made anew.
        status, d = api("/auth/login", {"login": uid, "password": _reset(uid, state)["password"]})
    if status != 200: raise Error(f"sign-in: {status}")
    return _keep(rec, d["token"], d["refreshToken"], d["expiresIn"], state)

# ---- leaving and coming back ----
def _service_token(state):
    rec = ensure_account(SERVICE, f"{SERVICE}@konbi.local", "konbi service", state)
    set_admin(SERVICE, rec, True, state)
    token = access_token(SERVICE, state)
    # Chatto keeps the admin role's permissions off until asked, for 15 minutes.
    status, d = api("/api/connect/chatto.api.v1.ViewerService/ActivatePrivilegedMode", {}, token)
    if status != 200: raise Error(f"privileged mode: {status} {d.get('message')}")
    return token

def set_active(uid, active, state):
    rec = state["people"][uid]
    if rec.get("active", True) == active: return
    status, d = api("/api/connect/chatto.admin.v1.AdminUserService/SetUserDeactivated",
                    {"userId": rec["id"], "deactivated": not active}, _service_token(state))
    if status != 200: raise Error(f"deactivation: {status} {d.get('message')}")
    rec["active"] = active
    if not active:
        for key in ("token", "refresh", "expires"): rec.pop(key, None)
        state["keys"] = {k: v for k, v in state["keys"].items() if v != uid}
        for t in [t for t, (who, _) in _tickets.items() if who == uid]: _tickets.pop(t)
    save(state); print(f"chat account {uid}: {'enabled again' if active else 'deactivated'}", flush=True)

def _ready(uid, mail, name, state):
    rec = ensure_account(uid, mail, name, state)
    if not rec.get("active", True): set_active(uid, True, state)
    return rec

# ---- provision.py ----
def allowed(info):
    """info from hooks.lookup: (dn, mail, in files group, team groups, display name)."""
    return bool(info[1]) and GROUP in info[3]

def issue_api(uid, info):
    if uid == SERVICE: raise Error("reserved", 403)
    with _lock:
        state = load()
        _ready(uid, info[1], info[4], state)
        return access_token(uid, state)

def issue_service(uid, info):
    """A key for /ticket; only the newest one of a person works."""
    if uid == SERVICE: raise Error("reserved", 403)
    key = secrets.token_urlsafe(32)
    with _lock:
        state = load()
        _ready(uid, info[1], info[4], state)
        state["keys"] = {k: v for k, v in state["keys"].items() if v != uid}
        state["keys"][_hash(key)] = uid; save(state)
    return key

# ---- tickets ----
def new_ticket(key):
    with _lock:
        uid = load()["keys"].get(_hash(key or ""))
        if not uid: raise Error("unknown key", 401)
        now = time.time()
        for t in [t for t, (_, end) in _tickets.items() if end < now]: _tickets.pop(t)
        if sum(who == uid for who, _ in _tickets.values()) >= MAX_TICKETS: raise Error("too many tickets", 429)
        ticket = secrets.token_urlsafe(32)
        _tickets[_hash(ticket)] = (uid, now + TICKET_SECONDS)
        return ticket

def redeem(ticket):
    with _lock:
        uid, end = _tickets.pop(_hash(ticket or ""), (None, 0))
        state = load()
        if not uid or end < time.time() or not state["people"].get(uid, {}).get("active"): raise Error("bad ticket", 401)
        # Chatto ends a live connection when its token expires.
        return access_token(uid, state, LIVE)

# ---- directory sync ----
def members():
    """{uid: (mail, display name, is admin)} for everyone with Chat."""
    out = {}
    with Connection(hooks.server, hooks.BIND_DN, hooks.BIND_PW, auto_bind=True) as c:
        c.search(f"ou=people,{hooks.BASE_DN}", "(objectClass=person)", SUBTREE, attributes=["uid", "mail", "cn", "memberOf"])
        for e in c.entries:
            uid, mail = str(e.uid), str(e.mail) if "mail" in e else ""
            groups = {str(g).split(",", 1)[0].split("=", 1)[-1].lower() for g in (e.memberOf.values if "memberOf" in e else [])}
            if uid == SERVICE or not mail or GROUP.lower() not in groups: continue
            out[uid] = (mail, str(e.cn) if "cn" in e and str(e.cn) else uid, ADMIN_GROUP in groups)
    return out

def sync_once():
    everyone = members()
    if not everyone: return                                  # directory trouble: change nothing
    known = {}
    if PROVIDER:
        try: share_members(everyone); known = subjects()
        except Exception as e: print(f"chat sign-in links: {e}", flush=True)           # accounts still are
    with _lock:
        state = load()
        for uid, (mail, name, admin) in everyone.items():
            try:
                rec = _ready(uid, mail, name, state)
                set_name(rec, name, state); set_admin(uid, rec, admin, state)
                if PROVIDER: link(uid, rec, known.get(uid), state)
            except Exception as e: print(f"chat account {uid}: {e}", flush=True)      # the others still are
        for uid in [u for u in state["people"] if u != SERVICE and u not in everyone]:
            try: set_active(uid, False, state)
            except Exception as e: print(f"chat account {uid}: not deactivated: {e}", flush=True)

def loop():
    time.sleep(10)
    while True:
        try: sync_once()
        except Exception as e: print(f"chat sync: {e}", flush=True)
        time.sleep(SECONDS)

# ---- HTTP ----
class Handler(BaseHTTPRequestHandler):
    server_version = "konbi-chat"

    def log_message(self, fmt, *args): pass                   # nothing about who opens Chat when

    def send(self, code, body):
        raw = json.dumps(body).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw))); self.send_header("Cache-Control", "no-store")
        self.end_headers(); self.wfile.write(raw)

    def do_GET(self):
        self.send(200 if self.path == "/healthz" else 404, {"ok": self.path == "/healthz"})

    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n < 0 or n > 4096: return self.send(400, {"error": "bad body"})
        body = _json(self.rfile.read(n))
        try:
            if self.path == "/ticket":
                kind, _, key = (self.headers.get("Authorization") or "").partition(" ")
                return self.send(200, {"ticket": new_ticket(key.strip() if kind == "Bearer" else "")})
            if self.path == "/redeem":
                given = self.headers.get("X-Relay-Secret", "")
                if len(RELAY_SECRET) < 32 or not hmac.compare_digest(given, RELAY_SECRET): return self.send(403, {"error": "forbidden"})
                return self.send(200, {"token": redeem(str(body.get("ticket") or "") if isinstance(body, dict) else "")})
            self.send(404, {"error": "not found"})
        except Error as e:
            if e.status >= 500: print(f"chat: {e}", flush=True)
            self.send(e.status, {"error": str(e) if e.status < 500 else "upstream"})
        except Exception as e:
            print(f"chat: {type(e).__name__}: {str(e)[:200]}", flush=True); self.send(502, {"error": "upstream"})

def serve():
    ThreadingHTTPServer(("0.0.0.0", 8005), Handler).serve_forever()
