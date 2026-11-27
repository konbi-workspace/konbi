""""Connect SFTPGo" (and "Connect Photos", immich_connect.py) for Bulwark plugins,
without an admin handing out keys. The flow below is shared; a backend says how to
check the person and make their key (SFTPGo here, Immich in immich_connect.py).

A login flow in the shape of Nextcloud's Login Flow v2, served next to SFTPGo
under https://files.<domain>/konbi-connect/ (Caddy routes it to port 8001):

  POST /konbi-connect/flow     -> {login_url, poll_endpoint, poll_token, code}
       Bulwark's server (plugin proxy) starts a flow. Internal network only.
  GET  /konbi-connect/approve?flow=<id>
       The user, signed in through Authelia (Caddy forward-auth sets Remote-User),
       sees which account is being connected and the code Bulwark shows.
  POST /konbi-connect/approve  Allow: creates a user-scope SFTPGo API key named
       "Bulwark Mail" for Remote-User (replacing their previous one).
  POST /konbi-connect/poll     {token} -> 404 pending | 200 {api_key, username} once.
       The proxy stores api_key as the plugin's credential (capture). Internal only.
  POST /konbi-connect/revoke   with the key in X-API-Key: deletes that key (Disconnect).

Flows live in memory, expire after 10 minutes and can be used once.
"""
import html, json, os, secrets, threading, time, urllib.parse, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from hooks import USERNAME_RE, lookup, user_object

SFTPGO = os.environ.get("SFTPGO_URL", "http://sftpgo:8080")
ADMIN_USER = os.environ.get("SFTPGO_ADMIN_USER", "admin")
ADMIN_PW = os.environ["SFTPGO_ADMIN_PASSWORD"]
PUBLIC = os.environ["PUBLIC_ORIGIN"].rstrip("/")          # https://files.<domain>
KEY_NAME = "Bulwark Mail"
FLOW_TTL = 600
MAX_FLOWS = 500

flows = {}            # flow id -> dict (both backends; ids are random)
lock = threading.Lock()

# ── SFTPGo admin API ────────────────────────────────────────────────
_token = {"value": "", "until": 0}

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
    _, keys = sftpgo("GET", "/api/v2/apikeys?limit=500")
    for k in keys or []:
        if k.get("user") == uid and str(k.get("name", "")) == name:
            sftpgo("DELETE", f"/api/v2/apikeys/{k['id']}")
    status, res = sftpgo("POST", "/api/v2/apikeys", {"name": name, "scope": 2, "user": uid,
                                                     "description": "bulwark-sftpgo, connected " + time.strftime("%Y-%m-%d")})
    if status not in (200, 201) or not res or not res.get("key"): raise RuntimeError(f"create key: {status}")
    return res["key"]

class SftpgoBackend:
    """Drive's backend: a user-scope SFTPGo API key."""
    name = "SFTPGo"
    public = PUBLIC
    port = 8001
    access_title = "No file storage"
    def allowed(self, uid):
        info = lookup(uid)
        return info if info and info[2] else None
    def no_access(self, uid):
        return f"The account <b>{html.escape(uid)}</b> has no SFTPGo storage. Ask your administrator."
    def what(self, uid):
        return f"Bulwark Mail will be able to read, add and share the files of <b>{html.escape(uid)}</b> on SFTPGo."
    def issue(self, uid, info):
        return issue_key(uid, info[1])
    def revoke(self, headers):
        key = headers.get("X-API-Key") or headers.get("X-SFTPGO-API-KEY") or ""
        if "." not in key: return 400, {"error": "no key"}
        status, _ = sftpgo("GET", "/api/v2/user/dirs?path=%2F", key=key)   # proves the caller holds the key
        if status != 200: return 401, {"error": "key not valid"}
        sftpgo("DELETE", f"/api/v2/apikeys/{urllib.parse.quote(key.split('.', 1)[0])}")
        return 200, {"revoked": True}

# ── flows ──────────────────────────────────────────────────────────
def new_code():
    alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"   # no 0/O, 1/I/L
    return "".join(secrets.choice(alphabet) for _ in range(4)) + "-" + "".join(secrets.choice(alphabet) for _ in range(4))

def sweep():
    now = time.time()
    for fid in [f for f, v in flows.items() if v["expires"] < now]:
        del flows[fid]

PAGE = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Connect to Bulwark Mail</title><style>
body{{font:15px/1.5 system-ui,sans-serif;background:#f6f7f9;color:#1d2433;margin:0;padding:16px}}
main{{max-width:440px;margin:10vh auto;background:#fff;border:1px solid #e3e6ea;border-radius:12px;padding:28px}}
h1{{font-size:20px;margin:0 0 12px}} .code{{font:600 22px ui-monospace,monospace;letter-spacing:2px;background:#eef2ff;border-radius:8px;padding:8px 12px;display:inline-block}}
.muted{{color:#5b6475;font-size:13px}} .row{{display:flex;gap:8px;margin-top:20px}}
button{{font:inherit;padding:9px 16px;border-radius:8px;border:1px solid #cfd5dd;background:#fff;cursor:pointer}}
button.primary{{background:#1d4ed8;color:#fff;border-color:#1d4ed8}}
@media (prefers-color-scheme:dark){{body{{background:#111418;color:#e7eaef}}main{{background:#1a1e24;border-color:#2b313a}}.code{{background:#25304a}}.muted{{color:#9aa3b2}}button{{background:#1a1e24;color:#e7eaef;border-color:#3a414c}}}}
</style></head><body><main>{body}</main></body></html>"""

def page(body):
    return PAGE.format(body=body).encode()

class Handler(BaseHTTPRequestHandler):
    server_version = "konbi-connect"
    backend = None        # set by make_handler()

    def send(self, code, body=b"", ctype="application/json"):
        if isinstance(body, (dict, list)): body = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype); self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if ctype.startswith("text/html"):
            self.send_header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'")
            self.send_header("X-Frame-Options", "DENY")
        self.end_headers(); self.wfile.write(body)

    def html(self, code, body): self.send(code, page(body), "text/html; charset=utf-8")

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(min(n, 4096)) if n else b""

    def internal(self):
        # Caddy sets X-Konbi-Public: 1 on requests from outside the Docker network.
        return self.headers.get("X-Konbi-Public") != "1"

    def user(self):
        uid = (self.headers.get("Remote-User") or "").lower()
        return uid if USERNAME_RE.match(uid) else ""

    def do_GET(self):
        url = urllib.parse.urlsplit(self.path)
        if url.path == "/healthz": return self.send(200, {"ok": True})
        if url.path != "/konbi-connect/approve": return self.send(404, {"error": "not found"})
        uid = self.user()
        fid = urllib.parse.parse_qs(url.query).get("flow", [""])[0]
        with lock:
            sweep(); flow = flows.get(fid)
        if not uid: return self.html(401, "<h1>Sign-in needed</h1><p>Open this page from Bulwark again.</p>")
        if not flow or flow["state"] != "pending":
            return self.html(410, f"<h1>This link has expired</h1><p class=muted>Start again from Bulwark: Settings → Add-ons → {self.backend.name}.</p>")
        if not self.backend.allowed(uid):
            return self.html(403, f"<h1>{self.backend.access_title}</h1><p>{self.backend.no_access(uid)}</p>")
        nonce = secrets.token_urlsafe(24)
        with lock:
            flow["nonce"], flow["nonce_user"] = nonce, uid
        self.html(200, f"""<h1>Connect {self.backend.name} to Bulwark Mail?</h1>
<p>{self.backend.what(uid)}</p>
<p>Bulwark shows this code:</p><p><span class=code>{html.escape(flow['code'])}</span></p>
<p class=muted>Only allow if you just clicked <b>Connect {self.backend.name}</b> in Bulwark and it shows the same code.
You can disconnect any time in Bulwark's settings.</p>
<form method=post action="/konbi-connect/approve"><input type=hidden name=flow value="{html.escape(fid)}"><input type=hidden name=nonce value="{nonce}">
<div class=row><button class=primary name=action value=allow>Allow</button><button name=action value=deny>Cancel</button></div></form>""")

    def do_POST(self):
        path = urllib.parse.urlsplit(self.path).path
        if path == "/konbi-connect/flow": return self.start_flow()
        if path == "/konbi-connect/poll": return self.poll()
        if path == "/konbi-connect/approve": return self.approve()
        if path == "/konbi-connect/revoke": return self.revoke()
        self.send(404, {"error": "not found"})

    def start_flow(self):
        if not self.internal(): return self.send(403, {"error": "internal only"})
        fid, token = secrets.token_urlsafe(24), secrets.token_urlsafe(32)
        with lock:
            sweep()
            if len(flows) >= MAX_FLOWS: return self.send(429, {"error": "too many open sign-ins"})
            flows[fid] = {"token": token, "code": new_code(), "state": "pending", "expires": time.time() + FLOW_TTL}
            code = flows[fid]["code"]
        pub = self.backend.public
        self.send(200, {"login_url": f"{pub}/konbi-connect/approve?flow={fid}",
                        "poll_endpoint": f"{pub}/konbi-connect/poll", "poll_token": token, "code": code,
                        "expires_in": FLOW_TTL})

    def poll(self):
        if not self.internal(): return self.send(403, {"error": "internal only"})
        try: token = json.loads(self.body() or b"{}").get("token", "")
        except ValueError: token = ""
        with lock:
            sweep()
            fid = next((f for f, v in flows.items() if secrets.compare_digest(v["token"], str(token))), None) if token else None
            flow = flows.get(fid)
            if not flow: return self.send(410, {"status": "expired"})
            if flow["state"] == "denied": del flows[fid]; return self.send(403, {"status": "denied"})
            if flow["state"] != "approved": return self.send(404, {"status": "pending"})
            del flows[fid]                       # one use
        self.send(200, {"api_key": flow["key"], "username": flow["user"]})

    def approve(self):
        if self.headers.get("Origin") not in (self.backend.public, None) or (self.headers.get("Sec-Fetch-Site") not in (None, "same-origin")):
            return self.html(403, "<h1>Refused</h1>")
        uid = self.user()
        form = urllib.parse.parse_qs(self.body().decode(errors="replace"))
        fid, nonce, action = (form.get(k, [""])[0] for k in ("flow", "nonce", "action"))
        with lock:
            sweep(); flow = flows.get(fid)
            ok = bool(uid and flow and flow["state"] == "pending" and flow.get("nonce")
                      and secrets.compare_digest(flow["nonce"], nonce) and flow.get("nonce_user") == uid)
            if ok: flow["state"] = "working"
        if not ok: return self.html(410, "<h1>This link has expired</h1><p class=muted>Start again from Bulwark.</p>")
        if action != "allow":
            with lock: flow["state"] = "denied"
            return self.html(200, "<h1>Cancelled</h1><p>Nothing was connected. You can close this tab.</p>")
        try:
            info = self.backend.allowed(uid)
            if not info: raise PermissionError("no access")
            key = self.backend.issue(uid, info)
        except Exception as e:
            self.log_message("approve %s failed: %s", uid, e)
            with lock: flow["state"] = "pending"
            return self.html(500, f"<h1>Something went wrong</h1><p>{self.backend.name} couldn't be connected. Try again in a moment.</p>")
        with lock: flow.update(state="approved", key=key, user=uid)
        self.log_message("approve %s: key issued", uid)
        self.html(200, "<h1>Connected</h1><p>You can close this tab and go back to Bulwark.</p>")

    def revoke(self):
        code, body = self.backend.revoke(self.headers)
        self.send(code, body)

def make_handler(backend):
    return type(f"{backend.name}Handler", (Handler,), {"backend": backend})

def serve():
    """Drive's connect on 8001; Photos' on 8002 when Immich is configured."""
    import threading
    backends = [SftpgoBackend()]
    if os.environ.get("IMMICH_URL"):
        from immich_connect import ImmichBackend
        backends.append(ImmichBackend())
    for b in backends[1:]:
        threading.Thread(target=ThreadingHTTPServer(("0.0.0.0", b.port), make_handler(b)).serve_forever, daemon=True).start()
    ThreadingHTTPServer(("0.0.0.0", backends[0].port), make_handler(backends[0])).serve_forever()
