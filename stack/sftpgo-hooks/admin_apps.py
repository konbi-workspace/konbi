"""Settings > Users & groups > Apps: turn an app on or off for the whole team, without SSH.

  GET /admin/apps                 [{id, name, version, enabled, locked}] the webmail's plugins
  PUT /admin/apps/<id> {enabled}  turns one on or off for everyone (the webmail's admin API)

Talks to the webmail's own admin API (BULWARK_URL, ADMIN_PASSWORD), as scripts/install-plugins.py
does. Nothing is uninstalled: a plugin turned off keeps its code and every person's data, and
turning it on again brings it all back. The plugins this page lives in (admin) and the ones people
need to sign in or reach their account (account) can't be turned off, so an administrator can't
lock themselves out."""
import http.cookiejar, json, os, re, urllib.parse, urllib.request

URL = os.environ.get("BULWARK_URL", "http://bulwark:3000").rstrip("/")
ORIGIN = os.environ.get("KONBI_WEBMAIL_URL", URL).rstrip("/")
PASSWORD = os.environ.get("BULWARK_ADMIN_PASSWORD", "")
LOCKED = {"admin", "account"}

class Error(Exception):
    def __init__(self, code, status=400):
        super().__init__(code); self.code, self.status = code, status

ID = re.compile(r"[a-z0-9][a-z0-9_-]{0,63}")

def _webmail(method, path, body=None):
    """One call to the webmail's admin API, after signing in (a fresh session each time: rare calls)."""
    if not PASSWORD: raise Error("not set up", 503)
    jar = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
    def go(m, p, b):
        req = urllib.request.Request(URL + p, data=None if b is None else json.dumps(b).encode(), method=m,
                                     headers={"Origin": ORIGIN, "Host": urllib.parse.urlsplit(ORIGIN).netloc,   # the webmail checks both
                                              **({"Content-Type": "application/json"} if b is not None else {})})
        with opener.open(req, timeout=15) as r: raw = r.read()
        return json.loads(raw) if raw else None
    try:
        go("POST", "/api/admin/auth", {"password": PASSWORD})
        return go(method, path, body)
    except Exception: raise Error("upstream", 502)

def apps(call=_webmail):
    listed = call("GET", "/api/admin/plugins")
    listed = listed.get("plugins", listed) if isinstance(listed, dict) else listed
    return sorted(({"id": p["id"], "name": p.get("name") or p["id"], "version": p.get("version") or "",
                    "enabled": bool(p.get("enabled")), "locked": p["id"] in LOCKED}
                   for p in listed or [] if isinstance(p, dict) and isinstance(p.get("id"), str)),
                  key=lambda a: (a["locked"], a["name"].lower()))

def route(m, p, body, call=_webmail):
    """admin_service's /admin/apps[/<id>]: the answer."""
    if m == "GET" and p == []: return apps(call)
    if m == "PUT" and len(p) == 1:
        pid = p[0]
        if not ID.fullmatch(pid): raise Error("not found", 404)
        enabled = (body() or {}).get("enabled")
        if not isinstance(enabled, bool): raise Error("bad value")
        if pid in LOCKED: raise Error("locked", 403)
        if pid not in {a["id"] for a in apps(call)}: raise Error("not found", 404)
        call("PATCH", "/api/admin/plugins", {"id": pid, "enabled": enabled, "forceEnabled": enabled})
        return next(a for a in apps(call) if a["id"] == pid)
    raise Error("not found", 404)
