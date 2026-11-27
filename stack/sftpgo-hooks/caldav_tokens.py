"""Tasks: phone passwords (Vikunja CalDAV tokens), port 8004.

Bulwark provisions a "tasks/caldav" credential per user (provision.py, issue below): a
random key, sent by the plugin as "Authorization: Bearer <key>" through Bulwark's proxy,
which only forwards it here. The key names the user; this service then uses the user's
Vikunja login (vikunja_connect state) for what an API token can't do:
  GET    /caldav/tokens        [{id, created}]
  POST   /caldav/tokens        {id, created, token}   the password, shown once
  DELETE /caldav/tokens/<id>
  GET    /mail-prefs           {email: bool}   Tasks emails on (default) or off
  PUT    /mail-prefs           {email: bool}   also sets Vikunja's reminder/overdue mails
  GET    /sort-prefs           -> {sort: bool, labels: [...]}   automatic mail sorting (decision 52)
  PUT    /sort-prefs           {sort: bool}
  POST   /ai/event-draft       {subject, from, text, today} -> a calendar event draft (ai_events.py)
  POST   /ai/task-draft        {subject, from, text, projects, today} -> a task draft (ai_drafts.py)
"""
import json, os, re, secrets, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import vikunja_connect as vc
import mail_relay
import hooks
import datetime as dt

ORIGIN = os.environ.get("CALDAV_TOKENS_ORIGIN", "http://sftpgo-hooks:8004")
KEYS = os.path.join(os.environ.get("STATE_DIR", "/state"), "caldav-keys.json")
MAX_TOKENS = 10
_lock = threading.Lock()

def _load():
    try:
        with open(KEYS) as f: return json.load(f)
    except (OSError, ValueError): return {}

def _save(d):
    tmp = KEYS + ".tmp"
    with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f: json.dump(d, f)
    os.replace(tmp, KEYS)

def issue(uid, info):
    """provision.py: a fresh key for uid; the user's older keys stop working."""
    key = secrets.token_urlsafe(32)
    with _lock:
        d = {k: u for k, u in _load().items() if u != uid}
        d[key] = uid; _save(d)
    return key

def ai_sort_categories():
    import ai_sort
    return ai_sort.CATEGORIES

def _uid(header):
    m = re.match(r"Bearer\s+(\S+)$", header or "")
    if not m: return None
    with _lock: return _load().get(m.group(1))

def _mail(uid):
    """The person's address (LLDAP), the one their Vikunja account was registered with."""
    info = hooks.lookup(uid)
    return (info[1] or "").lower() if info else ""

def _jwt(uid):
    st = vc.load()
    if uid not in st: raise RuntimeError("no account")
    return vc.login(uid, st[uid])

class Handler(BaseHTTPRequestHandler):
    server_version = "konbi-caldav"

    def send(self, code, body=None):
        raw = json.dumps(body).encode() if body is not None else b""
        self.send_response(code)
        if body is not None: self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw))); self.send_header("Cache-Control", "no-store")
        self.end_headers(); self.wfile.write(raw)

    def _who(self):
        uid = _uid(self.headers.get("Authorization"))
        if not uid: self.send(401, {"error": "unknown key"})
        return uid

    def do_GET(self):
        if self.path == "/healthz": return self.send(200, {"ok": True})
        if self.path == "/mail-prefs":
            uid = self._who()
            if not uid: return
            mail = _mail(uid)
            if not mail: return self.send(404, {"error": "no address"})
            return self.send(200, {"email": mail not in mail_relay.opted_out()})
        if self.path == "/sort-prefs":
            uid = self._who()
            if not uid: return
            import mail_sorter
            return self.send(200, {"sort": mail_sorter.enabled(uid), "labels": [{"id": k, "label": v[0], "color": v[1]} for k, v in ai_sort_categories().items()]})
        if self.path != "/caldav/tokens": return self.send(404, {"error": "not found"})
        uid = self._who()
        if not uid: return
        s, toks = vc.vk("GET", "/user/settings/token/caldav", token=_jwt(uid))
        if s != 200: return self.send(502, {"error": "upstream"})
        self.send(200, [{"id": t["id"], "created": t["created"]} for t in toks or []])

    def do_POST(self):
        if self.path == "/ai/event-draft":
            uid = self._who()
            return self._ai_draft(uid, "event") if uid else None
        if self.path == "/ai/task-draft":
            uid = self._who()
            return self._ai_draft(uid) if uid else None
        if self.path != "/caldav/tokens": return self.send(404, {"error": "not found"})
        uid = self._who()
        if not uid: return
        jwt = _jwt(uid)
        s, toks = vc.vk("GET", "/user/settings/token/caldav", token=jwt)
        if s == 200 and len(toks or []) >= MAX_TOKENS: return self.send(409, {"error": "too many"})
        s, t = vc.vk("PUT", "/user/settings/token/caldav", token=jwt)
        if s not in (200, 201): return self.send(502, {"error": "upstream"})
        self.log_message("caldav password created for %s", uid)
        self.send(201, {"id": t["id"], "created": t["created"], "token": t["token"]})

    def _ai_draft(self, uid, kind="task"):
        try: req = json.loads(self.rfile.read(min(int(self.headers.get("Content-Length") or 0), 64 * 1024)) or b"{}")
        except ValueError: return self.send(400, {"error": "bad json"})
        try: today = dt.date.fromisoformat(str(req.get("today") or ""))
        except ValueError: today = dt.date.today()
        email = {k: str(req.get(k) or "") for k in ("subject", "from", "text")}
        projects = [str(p)[:100] for p in (req.get("projects") or [])][:200]
        try:
            if kind == "event":
                import ai_events
                draft = ai_events.event_draft(email, today)
            else:
                import ai_drafts
                draft = ai_drafts.task_draft(email, projects, today)
        except Exception as e:
            self.log_message("ai draft for %s failed: %s", uid, e)
            return self.send(503, {"error": "ai unavailable"})
        self.log_message("ai draft for %s", uid)   # never the email itself
        self.send(200, draft)

    def do_PUT(self):
        if self.path == "/sort-prefs":
            uid = self._who()
            if not uid: return
            try: on = bool(json.loads(self.rfile.read(min(int(self.headers.get("Content-Length") or 0), 4096)) or b"{}").get("sort"))
            except ValueError: return self.send(400, {"error": "bad json"})
            import mail_sorter
            mail_sorter.set_enabled(uid, on)
            return self.send(200, {"sort": on})
        if self.path != "/mail-prefs": return self.send(404, {"error": "not found"})
        uid = self._who()
        if not uid: return
        try: on = bool(json.loads(self.rfile.read(min(int(self.headers.get("Content-Length") or 0), 1024)) or b"{}").get("email"))
        except ValueError: return self.send(400, {"error": "bad json"})
        jwt = _jwt(uid)
        mail = _mail(uid)
        s, u = vc.vk("GET", "/user", token=jwt)
        if s != 200 or not mail: return self.send(502, {"error": "upstream"})
        mail_relay.set_opt_out(mail, not on)
        settings = dict(u.get("settings") or {}); settings.update({"email_reminders_enabled": on, "overdue_tasks_reminders_enabled": on})
        vc.vk("POST", "/user/settings/general", settings, token=jwt)
        self.log_message("tasks emails %s for %s", "on" if on else "off", uid)
        self.send(200, {"email": on})

    def do_DELETE(self):
        m = re.match(r"^/caldav/tokens/(\d+)$", self.path)
        if not m: return self.send(404, {"error": "not found"})
        uid = self._who()
        if not uid: return
        s, _ = vc.vk("DELETE", f"/user/settings/token/caldav/{m.group(1)}", token=_jwt(uid))
        self.log_message("caldav password %s revoked for %s: %s", m.group(1), uid, s)
        self.send(204 if s in (200, 204) else 404 if s == 404 else 502)

def serve():
    ThreadingHTTPServer(("0.0.0.0", 8004), Handler).serve_forever()
