"""vault-service: between Bulwark's plugin proxy and Vaultwarden (bulwark-vault SPEC 3, 5, 6).

Port 8000, internal network only: the Vault plugin's requests. The proxy adds the person's
konbi key (Authorization); the plugin passes Vaultwarden's session in X-Vault-Token. Only
listed routes are forwarded, only for the caller's own account, and a 401 from Vaultwarden
is answered as 403: the proxy reads a 401 as "the konbi key was revoked".

Port 8001: POST /provision, which Bulwark calls (signed with VAULT_PROVISION_SECRET) to get
a person's konbi key. It isn't among the proxy's allowed addresses, so no plugin reaches it.

It also creates accounts while Vaultwarden's sign-up stays closed, every few minutes
disables the accounts of people who left the member group, and tells those who manage a
shared vault who has a vault and who has left (GET /people).

Nothing here can read a vault: what passes through is ciphertext, sign-in hashes and
session tokens, and none of it is logged.
"""
import base64, hashlib, hmac, http.client, ipaddress, json, os, re, secrets, threading, time, urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MAX_BODY = 2 * 1024 * 1024
MAX_IMPORT = 20 * 1024 * 1024                 # a whole export, encrypted
MAX_ATTACHMENT = 26 * 1024 * 1024             # a 25 MB file, encrypted, in its form
LARGE = threading.BoundedSemaphore(2)         # so many large requests are held in memory at once
MAX_AGE = 120                  # of a provisioning request, seconds
MEMBER_CACHE = 30              # seconds
CHECK_EVERY = int(os.environ.get("VAULT_CHECK_SECONDS") or 300)     # between two looks for leavers
MIN_PBKDF2, MIN_ARGON2 = 600_000, {"kdfIterations": 2, "kdfMemory": 19, "kdfParallelism": 1}

ID = r"[0-9a-fA-F-]{36}"
FILE = r"[0-9A-Za-z]{1,64}"                    # an attachment's identifier
# What a signed-in plugin may call on Vaultwarden: (methods, path, allowed query).
API_ROUTES = [
    ("GET", r"/api/sync", ("", "excludeDomains=true")),
    ("GET", r"/api/accounts/revision-date", ("",)),
    ("POST", r"/api/ciphers", ("",)),
    ("PUT DELETE", rf"/api/ciphers/{ID}", ("",)),
    ("PUT", rf"/api/ciphers/{ID}/(delete|restore)", ("",)),
    ("POST", r"/api/folders", ("",)),
    ("PUT DELETE", rf"/api/folders/{ID}", ("",)),
    ("POST", r"/api/ciphers/import", ("",)),
    ("POST", rf"/api/ciphers/{ID}/attachment/v2", ("",)),
    ("GET POST DELETE", rf"/api/ciphers/{ID}/attachment/{FILE}", ("",)),
    # The file itself, at the short-lived address Vaultwarden gave for it.
    ("GET", rf"/attachments/{ID}/{FILE}", (re.compile(r"token=[A-Za-z0-9_.-]+"),)),
    # Deleting one's own vault: Vaultwarden asks for the master password's hash.
    ("DELETE", r"/api/accounts", ("",)),
    # Shared vaults. Vaultwarden checks the caller's rights in each; creating one is limited
    # there to VAULT_OWNER (ORG_CREATION_USERS), and only people with a vault can be added.
    ("GET", rf"/api/users/{ID}/public-key", ("",)),
    ("POST", r"/api/organizations", ("",)),
    ("DELETE", rf"/api/organizations/{ID}", ("",)),
    ("GET", rf"/api/organizations/{ID}/users", ("includeCollections=true",)),
    ("POST", rf"/api/organizations/{ID}/users/invite", ("",)),
    ("POST", rf"/api/organizations/{ID}/users/{ID}/confirm", ("",)),
    ("PUT DELETE", rf"/api/organizations/{ID}/users/{ID}", ("",)),
    ("GET", rf"/api/organizations/{ID}/collections/details", ("",)),
    ("POST", rf"/api/organizations/{ID}/collections", ("",)),
    ("PUT DELETE", rf"/api/organizations/{ID}/collections/{ID}", ("",)),
    ("POST", r"/api/ciphers/create", ("",)),
    ("PUT", rf"/api/ciphers/{ID}/(share|collections_v2)", ("",)),
    # The account: master password and its derivation, address (both checked below),
    # two-step sign-in with an authenticator app.
    ("POST", r"/api/accounts/(kdf|email-token|email)", ("",)),
    ("GET", r"/api/two-factor", ("",)),
    ("POST", r"/api/two-factor/(get-authenticator|get-recover)", ("",)),
    ("POST DELETE", r"/api/two-factor/authenticator", ("",)),
]
OWNER_TYPES = (0, 1)                          # an organisation's owner or administrator
TOKEN_FIELDS = {"grant_type", "username", "password", "refresh_token", "scope", "client_id",
                "deviceType", "deviceIdentifier", "deviceName",
                "two_factor_provider", "two_factor_token", "two_factor_remember"}
SECOND_STEPS = ("0", "5", "8")                # authenticator app, this browser remembered, recovery code


class Refused(Exception):
    def __init__(self, code, error):
        super().__init__(error)
        self.code, self.error = code, error


def api_route(method, path, query):
    """Is this one of the Vaultwarden routes a plugin may call?"""
    return any(method in methods.split() and re.fullmatch(pattern, path)
               and any(q.fullmatch(query) if isinstance(q, re.Pattern) else q == query for q in queries)
               for methods, pattern, queries in API_ROUTES)


def body_limit(method, path):
    """The largest body a request may carry: files and imports are the large ones."""
    if method == "POST" and path == "/api/ciphers/import": return MAX_IMPORT
    if method == "POST" and re.fullmatch(rf"/api/ciphers/{ID}/attachment/{FILE}", path) and not path.endswith("/v2"): return MAX_ATTACHMENT
    return MAX_BODY


def token_subject(token):
    """The account a session token names. Not verified here: Vaultwarden checks the
    signature of every token it is given; this only refuses one that names someone else."""
    try:
        part = token.split(".")[1]
        return str(json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)))["sub"])
    except (IndexError, KeyError, ValueError, TypeError):
        return ""


def client_address(name):
    """A private address that stands for one person, so that Vaultwarden counts sign-in
    attempts per person (the proxy drops the real address)."""
    return str(ipaddress.IPv6Address(b"\xfd" + hashlib.sha256(name.encode()).digest()[:15]))


def strong_enough(kdf):
    if kdf["kdf"] == 0: return int(kdf["kdfIterations"]) >= MIN_PBKDF2
    if kdf["kdf"] == 1: return all(int(kdf[k]) >= v for k, v in MIN_ARGON2.items())
    raise ValueError("unknown derivation")


def check_account_change(path, body, current, directory):
    """A change of the master password's derivation, or of the address, refused unless it
    keeps the derivation strong and the vault under the caller's own address: the one it is
    under now (current), or the one the directory gives them (directory)."""
    try:
        data = json.loads(body)
        if path == "/api/accounts/kdf":
            if set(data) != {"masterPasswordHash", "authenticationData", "unlockData"}: raise ValueError("unexpected fields")
            auth, unlock = data["authenticationData"], data["unlockData"]
            if {auth["salt"], unlock["salt"]} != {current}: raise Refused(403, "not your address")
            if auth["kdf"] != unlock["kdf"]: raise ValueError("two derivations")
            if not strong_enough(auth["kdf"]): raise Refused(400, "derivation too weak")
        else:
            fields = {"masterPasswordHash", "newEmail"}
            if path == "/api/accounts/email": fields |= {"newMasterPasswordHash", "key", "token"}
            if set(data) != fields: raise ValueError("unexpected fields")
            if data["newEmail"] != directory: raise Refused(403, "not your address")
    except (KeyError, TypeError, AttributeError, ValueError) as e:
        raise Refused(400, "bad request") from e
    return json.dumps(data)             # what was checked is what is sent: no second reading of the original


def check_registration(body, email):
    """The plugin's registration, refused unless it is for the caller's own address, holds
    only the expected parts and derives the keys strongly enough."""
    try:
        if set(body) != {"email", "masterPasswordAuthentication", "masterPasswordUnlock", "userAsymmetricKeys"}:
            raise ValueError("unexpected fields")
        auth, unlock = body["masterPasswordAuthentication"], body["masterPasswordUnlock"]
        if {body["email"].lower(), auth["salt"], unlock["salt"]} != {email.lower()}:
            raise Refused(403, "not your address")
        kdf = auth["kdf"]
        if kdf != unlock["kdf"]: raise ValueError("two derivations")
        if not strong_enough(kdf): raise Refused(400, "derivation too weak")
        for value in (auth["masterPasswordAuthenticationHash"], unlock["masterKeyWrappedUserKey"],
                      body["userAsymmetricKeys"]["publicKey"], body["userAsymmetricKeys"]["encryptedPrivateKey"]):
            if not isinstance(value, str) or not value: raise ValueError("missing key")
    except (KeyError, TypeError, AttributeError, ValueError) as e:
        raise Refused(400, f"bad registration: {e}") from e


# ── Vaultwarden ─────────────────────────────────────────────────────
class Vaultwarden:
    def __init__(self, url, admin_token):
        u = urllib.parse.urlsplit(url)
        self.host, self.port, self.admin_token = u.hostname, u.port or 80, admin_token
        self.cookie, self.lock = "", threading.Lock()

    def request(self, method, path, body=None, headers=None, who="service"):
        """(status, headers, body bytes)."""
        c = http.client.HTTPConnection(self.host, self.port, timeout=30)
        try:
            c.request(method, path, body=body, headers={"User-Agent": "konbi-vault", "X-Real-IP": client_address(who), **(headers or {})})
            r = c.getresponse()
            return r.status, r.headers, r.read()
        finally:
            c.close()

    def _sign_in(self):
        status, headers, _ = self.request("POST", "/admin", urllib.parse.urlencode({"token": self.admin_token}),
                                          {"Content-Type": "application/x-www-form-urlencoded"})
        cookie = next((v.split(";", 1)[0] for v in headers.get_all("Set-Cookie") or [] if v.startswith("VW_ADMIN=")), "")
        if not cookie: raise RuntimeError(f"admin sign-in refused: {status}")
        self.cookie = cookie

    def admin(self, method, path, body=None, missing_ok=False):
        with self.lock:
            for attempt in (1, 2):
                if not self.cookie: self._sign_in()
                status, _, raw = self.request(method, "/admin" + path, None if body is None else json.dumps(body),
                                              {"Cookie": self.cookie, "Content-Type": "application/json", "Accept": "application/json"})
                if status != 401 or attempt == 2: break
                self.cookie = ""
        if status == 404 and missing_ok: return None
        if status != 200: raise RuntimeError(f"admin {method} {re.sub(ID, ':id', path.split('by-mail')[0])}: {status}")
        return json.loads(raw) if raw else None

    def by_mail(self, email): return self.admin("GET", "/users/by-mail/" + urllib.parse.quote(email, safe="@"), missing_ok=True)
    def by_id(self, uid): return self.admin("GET", f"/users/{uid}", missing_ok=True)
    def users(self): return self.admin("GET", "/users")
    def invite(self, email): return self.admin("POST", "/invite", {"email": email})
    def delete(self, uid): self.admin("POST", f"/users/{uid}/delete")
    def disable(self, uid): self.admin("POST", f"/users/{uid}/disable")
    def enable(self, uid): self.admin("POST", f"/users/{uid}/enable")

    def register(self, who, email, name, body):
        headers = {"Content-Type": "application/json", "Accept": "application/json"}
        status, _, raw = self.request("POST", "/identity/accounts/register/send-verification-email",
                                      json.dumps({"email": email, "name": name[:50]}), headers, who)
        if status != 200: raise RuntimeError(f"registration token: {status}")
        status, _, raw = self.request("POST", "/identity/accounts/register/finish",
                                      json.dumps({**body, "email": email, "emailVerificationToken": json.loads(raw)}), headers, who)
        if status != 200: raise RuntimeError(f"registration: {status}")


# ── State: who has which key and which account ──────────────────────
class State:
    """keys: person → hash of their konbi key; accounts: person → Vaultwarden account id;
    disabled: accounts this service disabled (only those are enabled again by itself)."""
    def __init__(self, path):
        self.path, self.lock = path, threading.RLock()
        try:
            with open(path) as f: self.data = json.load(f)
        except FileNotFoundError:
            self.data = {}
        for k, empty in (("keys", {}), ("accounts", {}), ("disabled", [])): self.data.setdefault(k, empty)

    def save(self):
        tmp = self.path + ".new"
        with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f: json.dump(self.data, f)
        os.replace(tmp, self.path)

    def issue(self, person):
        key = "kv_" + secrets.token_urlsafe(32)
        with self.lock:
            self.data["keys"][person] = hashlib.sha256(key.encode()).hexdigest(); self.save()
        return key

    def person_of(self, key):
        want = hashlib.sha256(key.encode()).hexdigest()
        with self.lock:
            return next((p for p, h in self.data["keys"].items() if hmac.compare_digest(h, want)), None)

    def account(self, person): return self.data["accounts"].get(person)

    def owner(self, account):
        return next((p for p, a in self.data["accounts"].items() if a == account), None)

    def bind(self, person, account):
        with self.lock:
            if account is None: self.data["accounts"].pop(person, None)
            else: self.data["accounts"][person] = account
            self.save()


# ── Rules ───────────────────────────────────────────────────────────
class Vault:
    def __init__(self, vw, state, directory, creator=""):
        """directory: member(person) → (mail, name) or None; members() → {person: mail};
        names() → {person: name}. creator: the address that may create a shared vault."""
        self.vw, self.state, self.directory, self.creator = vw, state, directory, creator.strip().lower()
        self.cache, self.creating = {}, threading.Lock()

    def member(self, person):
        hit = self.cache.get(person)
        if not hit or time.time() - hit[0] > MEMBER_CACHE:
            hit = self.cache[person] = (time.time(), self.directory.member(person))
        return hit[1]

    def me(self, person):
        """{state: none|ready|disabled, email, id} of the caller's own account."""
        info = self.member(person)
        if not info: raise Refused(403, "not a member")
        mail = info[0].lower()
        account = None
        bound = self.state.account(person)
        if bound:
            account = self.vw.by_id(bound)
            if not account: self.state.bind(person, None)          # deleted by an administrator
        if not account:
            account = self.vw.by_mail(mail)
            if account and self.state.owner(account["id"]) not in (None, person):
                raise Refused(403, "this account belongs to someone else")
        if not account or account.get("_status") == 1:             # 1: invited, never got a password
            return {"state": "none", "email": mail, "id": None}
        if self.state.account(person) != account["id"]: self.state.bind(person, account["id"])
        state = "ready" if account.get("userEnabled", True) else "disabled"
        return {"state": state, "email": account["email"].lower(), "id": account["id"]}

    def person_for(self, username):
        """Whom the webmail says is signed in: a konbi name, or a member's own address. An
        address is looked up as one: after an address change its first part is no longer
        the person's name, and may be someone else's."""
        name = str(username).strip().lower()
        if "@" not in name: return name
        found = [uid for uid, mail in self.directory.members().items() if mail.lower() == name]
        return found[0] if len(found) == 1 else ""

    def may_create(self, person):
        info = self.member(person)
        return bool(self.creator and info and info[0].lower() == self.creator)

    def people(self, person):
        """For whoever manages a shared vault: konbi's people with their vault, if any
        (state none, ready or disabled), and the vaults of people who left (state left)."""
        me = self.ready(person)
        mine = self.vw.by_id(me["id"])
        if not (self.may_create(person) or any(o.get("type") in OWNER_TYPES for o in mine.get("organizations") or [])):
            raise Refused(403, "only for those who manage a shared vault")
        members = self.directory.members()
        if not members: raise Refused(502, "unavailable")          # never "everyone left"
        names = self.directory.names()
        accounts = {a["id"]: a for a in self.vw.users() if a.get("_status") != 1}
        by_mail = {a["email"].lower(): a for a in accounts.values()}
        out, seen = [], set()
        for uid, mail in sorted(members.items()):
            account = accounts.get(self.state.account(uid)) or by_mail.get(mail.lower())
            if account and self.state.owner(account["id"]) not in (None, uid): account = None
            if account: seen.add(account["id"])
            state = "none" if not account else ("ready" if account.get("userEnabled", True) else "disabled")
            out.append({"name": names.get(uid) or uid, "email": (account["email"] if account else mail).lower(),
                        "userId": account["id"] if account else None, "state": state})
        for aid, account in accounts.items():
            if aid not in seen:
                out.append({"name": account.get("name") or account["email"], "email": account["email"].lower(), "userId": aid, "state": "left"})
        return out

    def register(self, person, body):
        with self.creating:
            me = self.me(person)
            if me["state"] != "none": raise Refused(409, "you already have a vault")
            check_registration(body, me["email"])
            half = self.vw.by_mail(me["email"])
            if half: self.vw.delete(half["id"])        # left by a creation that failed: no password, no item
            self.vw.invite(me["email"])
            try:
                self.vw.register(person, me["email"], self.member(person)[1], body)
            except Exception:
                left = self.vw.by_mail(me["email"])
                if left and left.get("_status") == 1: self.vw.delete(left["id"])
                raise
            made = self.me(person)
            if made["state"] != "ready": raise RuntimeError("the new account isn't ready")
            return made

    def ready(self, person):
        me = self.me(person)
        if me["state"] != "ready": raise Refused(403, "no vault" if me["state"] == "none" else "disabled")
        return me

    def check_leavers(self):
        """Disable the accounts of people who aren't members any more; enable again those
        this service disabled whose person is back. An empty directory answer changes nothing."""
        members = self.directory.members()
        if not members: return []
        mails = {m.lower() for m in members.values()}
        done = []
        for account in self.vw.users():
            aid, owner = account["id"], self.state.owner(account["id"])
            allowed = owner in members if owner else account["email"].lower() in mails
            enabled = account.get("userEnabled", True)
            with self.state.lock:
                ours = self.state.data["disabled"]
                if not allowed and enabled:
                    self.vw.disable(aid); done.append(("disabled", owner or aid))
                    if aid not in ours: ours.append(aid); self.state.save()
                elif allowed and aid in ours:
                    if not enabled: self.vw.enable(aid); done.append(("enabled", owner or aid))
                    ours.remove(aid); self.state.save()
        if done: self.cache.clear()
        return done

    def forward(self, person, method, path, query, headers, body):
        """(status, content type, body) of an allowed request, passed to Vaultwarden."""
        out = {"Accept": "application/json"}
        if headers.get("Content-Type"): out["Content-Type"] = headers["Content-Type"]
        sign_in = None
        if (method, path, query) == ("POST", "/identity/accounts/prelogin", ""):
            me = self.ready(person)
            try: asked = str(json.loads(body)["email"]).lower()
            except (ValueError, KeyError, TypeError) as e: raise Refused(400, "bad request") from e
            if asked != me["email"]: raise Refused(403, "not your address")
            body = json.dumps({"email": me["email"]})
        elif (method, path, query) == ("POST", "/identity/connect/token", ""):
            sign_in = self.ready(person)
            try: form = urllib.parse.parse_qs(body.decode(), keep_blank_values=True, strict_parsing=True)
            except (UnicodeDecodeError, ValueError) as e: raise Refused(400, "bad request") from e
            if set(form) - TOKEN_FIELDS or any(len(v) != 1 for v in form.values()): raise Refused(400, "unexpected fields")
            grant = form.get("grant_type", [""])[0]
            if grant not in ("password", "refresh_token"): raise Refused(403, "grant not allowed")
            if grant == "password" and form.get("username", [""])[0].lower() != sign_in["email"]: raise Refused(403, "not your address")
            if "two_factor_provider" in form and form["two_factor_provider"][0] not in SECOND_STEPS: raise Refused(403, "second step not allowed")
            body = urllib.parse.urlencode({k: v[0] for k, v in form.items()}).encode()
            out["Content-Type"] = "application/x-www-form-urlencoded"
        elif api_route(method, path, query):
            me = self.ready(person)
            session = headers.get("X-Vault-Token", "")
            if not session.startswith("Bearer "): raise Refused(403, "session")
            if token_subject(session[7:]) != me["id"]: raise Refused(403, "session")
            if method == "POST" and path.startswith("/api/accounts/") and path.rsplit("/", 1)[1] in ("kdf", "email-token", "email"):
                body = check_account_change(path, body, me["email"], self.member(person)[0].lower())
            out["Authorization"] = session
        else:
            raise Refused(404, "not found")
        status, answer_headers, raw = self.vw.request(method, path + (f"?{query}" if query else ""), body or None, out, person)
        if status == 401: raise Refused(403, "session")
        if sign_in and status == 200:
            try: subject = token_subject(json.loads(raw)["access_token"])
            except (ValueError, KeyError, TypeError) as e: raise Refused(502, "unexpected answer") from e
            if subject != sign_in["id"]: raise Refused(403, "session")
        return status, answer_headers.get("Content-Type", "application/json"), raw


# ── HTTP ────────────────────────────────────────────────────────────
class Base(BaseHTTPRequestHandler):
    server_version = "konbi-vault"
    sys_version = ""
    timeout = 60

    def log_request(self, code="-", size="-"):
        path = self.path.split("?", 1)[0]
        if path != "/healthz":
            self.log_message("%s %s %s %s", getattr(self, "person", None) or "-", self.command, re.sub(ID, ":id", path[:80]), getattr(code, "value", code))

    def log_error(self, form, *args):
        self.log_message("bad request")                # the original line may hold a file's token

    def send(self, code, body, kind="application/json"):
        raw = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code); self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(raw))); self.send_header("Cache-Control", "no-store")
        self.end_headers(); self.wfile.write(raw)

    def length(self, limit=MAX_BODY):
        if self.headers.get("Transfer-Encoding"): raise Refused(411, "length required")
        try: n = int(self.headers.get("Content-Length") or 0)
        except ValueError as e: raise Refused(400, "bad length") from e
        if n < 0 or n > limit: raise Refused(413, "too large")
        return n

    def body(self, limit=MAX_BODY): return self.rfile.read(self.length(limit))

    def answer(self, work):
        try: work()
        except Refused as e: self.send(e.code, {"error": e.error})
        except BrokenPipeError: pass
        except Exception as e:
            # Only this service's own messages: another's may quote a header or a body.
            self.log_message("failed: %s %s", type(e).__name__, str(e)[:200] if type(e) is RuntimeError else "")
            self.send(502, {"error": "unavailable"})


def api_handler(vault):
    class Api(Base):
        def handle_any(self):
            def work():
                self.person = None
                path, _, query = self.path.partition("?")
                if self.command == "GET" and path == "/healthz": return self.send(200, {"ok": True})
                key = self.headers.get("Authorization", "")
                self.person = vault.state.person_of(key[7:]) if key.startswith("Bearer ") else None
                if not self.person: raise Refused(401, "unknown key")     # Bulwark then asks for a new one
                limit = body_limit(self.command, path)
                if self.length(limit) > MAX_BODY:
                    with LARGE: return respond(path, query, self.body(limit))
                return respond(path, query, self.body(limit))

            def respond(path, query, body):
                if self.command == "GET" and path == "/me":
                    me = vault.me(self.person)
                    return self.send(200, {"state": me["state"], "email": me["email"], "creator": vault.may_create(self.person),
                                           "address": vault.member(self.person)[0].lower(),
                                           "apps": os.environ.get("VAULT_APPS_URL", "")})      # where the Bitwarden apps connect
                if self.command == "GET" and path == "/people" and not query:
                    return self.send(200, {"people": vault.people(self.person)})
                if self.command == "POST" and path == "/register":
                    try: data = json.loads(body)
                    except ValueError as e: raise Refused(400, "bad json") from e
                    me = vault.register(self.person, data)
                    return self.send(200, {"state": me["state"], "email": me["email"]})
                status, kind, raw = vault.forward(self.person, self.command, path, query, self.headers, body)
                self.send(status, raw, kind)
            self.answer(work)
        do_GET = do_POST = do_PUT = do_DELETE = handle_any
    return Api


def provision_handler(vault, secret, origin):
    class Provision(Base):
        def do_GET(self):
            self.send(200 if self.path == "/healthz" else 404, {"ok": self.path == "/healthz"})

        def do_POST(self):
            def work():
                self.person = None
                if self.path != "/provision": raise Refused(404, "not found")
                body = self.body()
                want = hmac.new(secret, body, hashlib.sha256).hexdigest()
                if not hmac.compare_digest(want, self.headers.get("X-Provision-Signature", "")): raise Refused(401, "bad signature")
                try:
                    req = json.loads(body)
                    fresh = abs(time.time() - float(req["ts"])) <= MAX_AGE
                    kind = f"{req['pluginId']}/{req['credentialId']}"
                    username = str(req["username"])
                except (ValueError, KeyError, TypeError) as e: raise Refused(400, "bad request") from e
                if not fresh: raise Refused(401, "stale")
                if kind != "vault/service": raise Refused(404, "unknown credential")
                person = vault.person_for(username)
                if not re.fullmatch(r"[a-z0-9._-]{2,64}", person) or not vault.member(person): raise Refused(403, "no access")
                self.person = person
                self.send(200, {"secret": vault.state.issue(person), "origin": origin, "username": person})
            self.answer(work)
    return Provision


class Directory:
    """LLDAP, read only."""
    def __init__(self):
        from ldap3 import Server
        self.base = os.environ["LDAP_BASE_DN"]
        self.bind = (os.environ["LDAP_BIND_DN"], os.environ["LDAP_BIND_PASSWORD"])
        self.group = f"cn={os.environ.get('VAULT_MEMBER_GROUP', 'konbi')},ou=groups,{self.base}".lower()
        self.server = Server(os.environ.get("LDAP_URL", "ldap://lldap:3890"))

    def _search(self, query):
        from ldap3 import Connection, SUBTREE
        with Connection(self.server, *self.bind, auto_bind=True, receive_timeout=15) as c:
            c.search(f"ou=people,{self.base}", query, SUBTREE, attributes=["uid", "mail", "cn", "memberOf"])
            return [(str(e.uid), str(e.mail) if "mail" in e else "", str(e.cn) if "cn" in e and str(e.cn) else str(e.uid),
                     [str(g).lower() for g in (e.memberOf.values if "memberOf" in e else [])]) for e in c.entries]

    def member(self, person):
        from ldap3.utils.conv import escape_filter_chars
        for uid, mail, name, groups in self._search(f"(uid={escape_filter_chars(person)})"):
            if mail and self.group in groups: return (mail, name)
        return None

    def members(self):
        return {uid: mail for uid, mail, _, groups in self._search("(uid=*)") if mail and self.group in groups}

    def names(self):
        return {uid: name for uid, mail, name, groups in self._search("(uid=*)") if mail and self.group in groups}


def watch(vault):
    while True:
        try:
            for what, who in vault.check_leavers(): print(f"vault: {what} the account of {who}", flush=True)
        except Exception as e:
            print(f"vault: leaver check failed: {type(e).__name__} {str(e)[:200]}", flush=True)
        time.sleep(CHECK_EVERY)


def main():
    secret = os.environ.get("VAULT_PROVISION_SECRET", "").encode()
    admin = os.environ.get("VAULT_ADMIN_TOKEN", "")
    if len(secret) < 32 or len(admin) < 32: raise SystemExit("VAULT_PROVISION_SECRET and VAULT_ADMIN_TOKEN (32 characters or more) are required")
    vault = Vault(Vaultwarden(os.environ.get("VAULTWARDEN_URL", "http://vaultwarden:80"), admin),
                  State(os.path.join(os.environ.get("STATE_DIR", "/state"), "vault.json")), Directory(),
                  os.environ.get("VAULT_OWNER", ""))
    origin = os.environ.get("VAULT_ORIGIN", "http://vault-service:8000")
    threading.Thread(target=watch, args=(vault,), daemon=True).start()
    provision = ThreadingHTTPServer(("0.0.0.0", 8001), provision_handler(vault, secret, origin))
    threading.Thread(target=provision.serve_forever, daemon=True).start()
    print("vault-service: API on 8000, provisioning on 8001", flush=True)
    ThreadingHTTPServer(("0.0.0.0", 8000), api_handler(vault)).serve_forever()


if __name__ == "__main__":
    main()
