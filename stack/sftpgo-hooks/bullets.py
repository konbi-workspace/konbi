"""Bullets: SilverBullet in each person's Drive (wiki decision 271, stack README "Bullets").

Caddy asks this service before it lets a signed-in person reach SilverBullet:
GET /ensure, with Authelia's Remote-User. The person's space is made the first time:
a SilverBullet space at /<user> whose pages are the files of `Bullets/` in their Drive.

- 200: the space is there (made now if it wasn't).
- 403: no such person in Drive (no home folder), or a name SilverBullet can't take.
- 502: SilverBullet did not answer.

SilverBullet keeps no accounts of its own here: every space is open to whoever reaches it,
and Caddy lets a person reach only their own (/<user>/...). Its dashboard answers on its
internal address only, signed in as konbi's administrator account, whose password is
BULLETS_ADMIN_PASSWORD. The first call, on an empty server, runs SilverBullet's setup.
"""
import http.cookiejar, json, os, re, sys, threading, time, urllib.error, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

SB = os.environ.get("BULLETS_INTERNAL_URL", "http://bullets:3000")
ADMIN = "konbi-admin"
PASSWORD = os.environ.get("BULLETS_ADMIN_PASSWORD", "")
HOMES = os.environ.get("BULLETS_HOMES", "/homes")   # Drive's people's folders, read only, to see who has one
DRIVE = "/drive"                                    # the same folders, as SilverBullet sees them
FOLDER = "Bullets"
NAME = re.compile(r"^[a-z0-9][a-z0-9._-]{0,63}$")
# konbi's look, in every space (SilverBullet's own theme otherwise).
HEAD = ("<style>:root{--ui-accent-color:#4f83ee;--ui-accent-text-color:#4f83ee;"
        "--editor-font:\"Geist\",ui-sans-serif,system-ui,-apple-system,\"Segoe UI\",sans-serif;"
        "--ui-font:\"Geist\",ui-sans-serif,system-ui,-apple-system,\"Segoe UI\",sans-serif}</style>")


def log(*parts):
    print("bullets:", *parts, file=sys.stderr, flush=True)


class SilverBullet:
    """konbi's administrator session on SilverBullet's dashboard, and the spaces it knows."""

    def __init__(self, base=SB, password=PASSWORD):
        self.base, self.password = base, password
        self.lock = threading.Lock()
        self.spaces = None          # prefix -> space id, once read
        self._new_session()

    def _new_session(self):
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def call(self, method, path, body=None):
        req = urllib.request.Request(self.base + path, method=method,
                                     data=json.dumps(body).encode() if body is not None else None,
                                     headers={"Content-Type": "application/json", "Origin": self.base})
        try:
            with self.opener.open(req, timeout=60) as r:
                raw = r.read()
                return r.status, json.loads(raw) if raw else None
        except urllib.error.HTTPError as e:
            raw = e.read()
            try: return e.code, json.loads(raw)
            except ValueError: return e.code, raw[:300].decode(errors="replace")

    def space_config(self, user):
        return {"name": user, "folder": f"{DRIVE}/{user}/{FOLDER}", "binding": {"prefix": f"/{user}"},
                "access": "write", "revisions": "unmanaged", "description": f"{user}'s Bullets", "headHtml": HEAD}

    def in_setup(self):
        status, _ = self.call("GET", "/.setup/api/status")
        return status == 200

    def login(self):
        status, body = self.call("POST", "/.dashboard/api/login", {"username": ADMIN, "password": self.password})
        if status != 200: raise RuntimeError(f"login: {status} {body}")

    def admin(self, method, path, body=None):
        status, out = self.call(method, "/.dashboard/api/admin" + path, body)
        if status == 401:
            self._new_session(); self.login()
            status, out = self.call(method, "/.dashboard/api/admin" + path, body)
        return status, out

    def settle(self):
        """Once per start: the server's settings (no headless browser, no MCP) and the spaces."""
        status, out = self.admin("PUT", "/server-config", {"runtimeApi": False, "mcp": False, "serverName": "Bullets"})
        if status >= 300: log("server-config", status, str(out)[:200])
        status, out = self.admin("GET", "/spaces")
        if status != 200: raise RuntimeError(f"spaces: {status} {out}")
        self.spaces = {c["binding"].get("prefix"): sid for sid, c in out.items() if isinstance(c, dict) and c.get("binding")}

    def ensure(self, user):
        with self.lock:
            if self.spaces is not None and f"/{user}" in self.spaces: return False
            if self.in_setup():
                cfg = self.space_config(user)
                status, out = self.call("POST", "/.setup/api/complete", {
                    "adminUsername": ADMIN, "adminPassword": self.password, "primaryUrl": self.base,
                    "space": {"name": user, "prefix": f"/{user}", "folder": cfg["folder"], "revisions": "unmanaged"}})
                if status != 200: raise RuntimeError(f"setup: {status} {out}")
                log("setup done, first space", user)
                # The server then restarts as a configured one: wait for its dashboard.
                for _ in range(60):
                    time.sleep(0.5)
                    if self.in_setup(): continue
                    try: self.login(); break
                    except RuntimeError: continue
                else: raise RuntimeError("SilverBullet did not come back after its setup")
                self.settle()
                sid = self.spaces.get(f"/{user}")
                if sid:   # the setup's space as every other: open to Caddy, konbi's look
                    self.admin("PATCH", f"/spaces/{sid}", {"access": "write", "headHtml": HEAD, "description": cfg["description"]})
                return True
            if self.spaces is None:
                self.login(); self.settle()
                if f"/{user}" in self.spaces: return False
            status, out = self.admin("POST", "/spaces", self.space_config(user))
            if status != 200: raise RuntimeError(f"create {user}: {status} {out}")
            self.spaces[f"/{user}"] = out.get("id")
            log("space made for", user)
            return True


sb = SilverBullet()


def has_drive(user):
    return os.path.isdir(os.path.join(HOMES, user))


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args): pass

    def answer(self, code, text=""):
        body = text.encode()
        self.send_response(code)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.split("?")[0] != "/ensure": return self.answer(404, "not found")
        user = (self.headers.get("Remote-User") or "").strip()
        if not NAME.match(user) or not has_drive(user):
            return self.answer(403, "Bullets lives in Drive: this account has no Drive.")
        try:
            sb.ensure(user)
        except Exception as e:
            log("ensure", user, type(e).__name__, str(e)[:300])
            return self.answer(502, "Bullets is not ready.")
        self.answer(200, "ok")


def serve(port=8008):
    if len(PASSWORD) < 16: sys.exit("BULLETS_ADMIN_PASSWORD missing or too short")
    log("listening on", port)
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()


if __name__ == "__main__":
    serve()
