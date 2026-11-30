"""konbi's own service for its plugins, port 8004; first made for Tasks' phone passwords
(Vikunja CalDAV tokens). It runs whatever optional parts are on.

Bulwark provisions a credential per user and plugin (provision.py, issue below): a
random key, sent by the plugin as "Authorization: Bearer <key>" through Bulwark's proxy,
which only forwards it here. The key names the user and the plugin it was made for, and
opens that plugin's routes only (key_routes.py). For Tasks, this service uses the user's
Vikunja login (vikunja_connect state) for what an API token can't do:
  GET    /caldav/tokens        [{id, created}]
  POST   /caldav/tokens        {id, created, token}   the password, shown once
  DELETE /caldav/tokens/<id>
  GET    /mail-prefs           {email: bool}   Tasks emails on (default) or off
  PUT    /mail-prefs           {email: bool}   also sets Vikunja's reminder/overdue mails
  GET    /sort-prefs           -> {sort: bool, labels: [...]}   automatic mail sorting (decision 52)
  PUT    /sort-prefs           {sort: bool}
  /projects, /people   see projects.py
  /drive/shared, /drive/move   see places.py
  GET, PUT /linking {on}        add my new emails to projects (mail_linker.py, decision 56)
  POST   /ai/event-draft       {subject, from, text, today} -> a calendar event draft (ai_events.py)
  POST   /ai/task-draft        {subject, from, text, projects, today} -> a task draft (ai_drafts.py)
"""
import json, os, re, secrets, threading, urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import key_routes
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

def _named(v):
    """(uid, purpose) of a stored key: "uid|purpose", or just "uid" (Tasks, before 2026-11-27)."""
    uid, _, purpose = str(v).partition("|")
    return uid, purpose or "tasks"

def issue_for(purpose):
    """provision.py: a fresh key for uid and this plugin credential; only that
    credential's older key stops working (each plugin has its own)."""
    def issue(uid, info):
        key = secrets.token_urlsafe(32)
        tag = f"{uid}|{purpose}"
        with _lock:
            d = {k: v for k, v in _load().items() if v != tag and not (purpose == "tasks" and v == uid)}
            d[key] = tag; _save(d)
        return key
    return issue

issue = issue_for("tasks")

def ai_sort_categories():
    import ai_sort
    return ai_sort.CATEGORIES

def _holder(header):
    """(uid, purpose) of the request's key, or (None, None)."""
    m = re.match(r"Bearer\s+(\S+)$", header or "")
    if not m: return None, None
    with _lock: v = _load().get(m.group(1))
    return _named(v) if v else (None, None)

def _mail(uid):
    """The person's address (LLDAP), the one their Vikunja account was registered with."""
    info = hooks.lookup(uid)
    return (info[1] or "").lower() if info else ""

def _jwt(uid):
    st = vc.load()
    if uid not in st: raise RuntimeError("no account")
    return vc.session(uid, st[uid])

# AI, Projects and Tasks are optional (compose.ai.yaml, compose.projects.yaml, compose.tasks.yaml).
def tasks_on(): return bool(os.environ.get("VIKUNJA_URL"))
def ai_on(): return bool(os.environ.get("OLLAMA_URL"))
def projects_on(): return os.environ.get("PROJECTS_APP") == "on"
# Without Projects, what Tasks and Drive ask about them: there are none.
NO_PROJECTS = {"/projects": [], "/project-folders": [], "/project-folder": {}}

class Handler(BaseHTTPRequestHandler):
    def _projects(self, method):
        """Projects routes (projects.py): True when handled."""
        path = self.path.split("?", 1)[0]
        if not (path == "/projects" or path.startswith("/projects/") or path in ("/people", "/linking", "/project-folder", "/project-folders", "/project-covers")): return False
        uid = self._who()
        if not uid: return True
        if not projects_on():
            if method == "GET" and path in NO_PROJECTS: self.send(200, NO_PROJECTS[path])
            else: self.send(404, {"error": "no projects"})
            return True
        import projects as pr
        body = {}
        if method in ("POST", "PUT"):
            try: body = json.loads(self.rfile.read(min(int(self.headers.get("Content-Length") or 0), 64 * 1024)) or b"{}")
            except ValueError: self.send(400, {"error": "bad json"}); return True
        parts = path.strip("/").split("/")
        try:
            if path == "/people" and method == "GET": return self.send(200, pr.people()) or True
            if path == "/linking":                            # new mail into my projects (mail_linker.py)
                import mail_linker
                if method == "PUT": mail_linker.SWITCH.set(uid, bool(body.get("on")))
                if method in ("GET", "PUT"): return self.send(200, {"on": mail_linker.SWITCH.enabled(uid)}) or True
            if path == "/project-folder" and method == "GET":
                q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
                return self.send(200, pr.folder_state(uid, (q.get("path") or [""])[0])) or True
            if path == "/project-folder" and method == "POST":
                p = pr.create_from_folder(uid, body.get("path"), body.get("name"), body.get("ref"), body.get("members") or [])
                self.log_message("project made from a folder by %s", uid)
                return self.send(201, pr.public(p)) or True
            if path == "/project-folders" and method == "GET": return self.send(200, pr.my_folders(uid)) or True
            if path == "/project-covers" and method == "GET": return self.send(200, pr.covers(uid)) or True
            if path == "/projects" and method == "GET": return self.send(200, [pr.public(p) for p in pr.mine(uid)]) or True
            if path == "/projects/folders" and method == "GET": return self.send(200, pr.team_groups_of(uid)) or True
            if path == "/projects/adopt" and method == "POST": return self.send(201, pr.public(pr.adopt(uid, body.get("name"), body.get("ref")))) or True
            if path == "/projects" and method == "POST":
                p = pr.create(uid, body.get("name"), body.get("ref"), body.get("members") or [])
                self.log_message("project created by %s", uid)
                return self.send(201, pr.public(p)) or True
            if len(parts) >= 2:
                p = pr.find(uid, parts[1])
                if len(parts) == 2 and method == "GET": return self.send(200, pr.overview(uid, p)) or True
                if parts[2:] == ["cover"] and method == "GET": return self.send_image(*pr.cover_image(uid, p)) or True
                if parts[2:] == ["photos"] and method == "GET": return self.send(200, pr.photos(uid, p)) or True
                if parts[2:] == ["chat"] and method == "GET": return self.send(200, pr.chat(uid, p)) or True
                if len(parts) == 4 and parts[2] == "photos" and method == "GET": return self.send_image(*pr.photo_thumbnail(uid, p, parts[3])) or True
                if parts[2:] == ["summary"] and method in ("GET", "POST"):     # the AI summary of my page
                    if not ai_on(): return self.send(200, {"state": "ready", "items": [], "at": None}) or True   # the facts only
                    import ai_summary
                    if method == "GET": return self.send(200, ai_summary.current(uid, p["slug"])) or True
                    return self.send(200, ai_summary.request(uid, p, body)) or True
                if parts[2:] == ["members"] and method == "PUT": return self.send_project(pr.set_members(p, pr._known([str(m) for m in body.get("members") or []])))
                if parts[2:] == ["contacts"] and method == "PUT": return self.send_project(pr.set_contacts(p, body.get("contacts") or []))
                if parts[2:] == ["settings"] and method == "PUT": return self.send_project(pr.rename(p, body.get("name", p["name"]), body.get("ref")))
                if parts[2:] == ["status"] and method == "PUT": return self.send_project(pr.set_status(p, body.get("status")))
            self.send(404, {"error": "not found"})
        except pr.Error as e: self.send(e.status, {"error": e.code})
        except Exception as e:
            self.log_message("projects: %s", str(e)[:200]); self.send(502, {"error": "upstream"})
        return True

    def send_project(self, p):
        """Answers a changed project; its members' contact categories follow (contact_categories.py)."""
        import contact_categories, projects as pr
        contact_categories.soon(p["members"])
        self.send(200, pr.public(p))
        return True

    server_version = "konbi-caldav"

    def log_request(self, code="-", size="-"):
        if self.path == "/healthz": return                    # the container's health check
        self.log_message('"%s %s" %s', self.command, self.path.split("?", 1)[0], getattr(code, "value", code))

    def send(self, code, body=None):
        raw = json.dumps(body).encode() if body is not None else b""
        self.send_response(code)
        if body is not None: self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw))); self.send_header("Cache-Control", "no-store")
        self.end_headers(); self.wfile.write(raw)

    def send_image(self, raw, kind):
        self.send_response(200)
        for name, value in (("Content-Type", kind), ("Content-Length", str(len(raw))), ("Cache-Control", "no-store"), ("X-Content-Type-Options", "nosniff")):
            self.send_header(name, value)
        self.end_headers(); self.wfile.write(raw)

    def _who(self):
        """The person whose key this is, if the key opens this route; else answers and None."""
        uid, purpose = _holder(self.headers.get("Authorization"))
        if not uid: return self.send(401, {"error": "unknown key"})
        path = self.path.split("?", 1)[0]
        if not key_routes.allowed(purpose, self.command, path):
            self.log_message("refused: a %s key of %s for %s %s", purpose, uid, self.command, path)
            return self.send(403, {"error": "not for this key"})
        if not tasks_on() and (path == "/mail-prefs" or path.startswith("/caldav/")):
            return self.send(404, {"error": "no tasks"})
        return uid

    def _drive(self, method):
        """Moving shared folders (places.py), for the Drive plugin: True when handled."""
        route = (method, self.path.split("?", 1)[0])
        if route not in (("GET", "/drive/shared"), ("POST", "/drive/move")): return False
        uid = self._who()
        if not uid: return True
        import places
        try:
            if method == "GET": return self.send(200, places.shared(uid)) or True
            try: body = json.loads(self.rfile.read(min(int(self.headers.get("Content-Length") or 0), 8 * 1024)) or b"{}")
            except ValueError: return self.send(400, {"error": "bad json"}) or True
            places.move(uid, body.get("from"), body.get("to"))
            self.log_message("shared folder moved by %s", uid)
            self.send(200, {"ok": True})
        except places.Error as e: self.send(e.status, {"error": e.code})
        except Exception as e:
            self.log_message("drive: %s", type(e).__name__); self.send(502, {"error": "upstream"})
        return True

    def do_GET(self):
        if self._drive("GET"): return
        if self._projects("GET"): return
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
            if not ai_on(): return self.send(501, {"error": "no ai"})
            import mail_sorter
            return self.send(200, {"sort": mail_sorter.enabled(uid), "labels": [{"id": k, "label": v[0], "color": v[1]} for k, v in ai_sort_categories().items()]})
        if self.path != "/caldav/tokens": return self.send(404, {"error": "not found"})
        uid = self._who()
        if not uid: return
        s, toks = vc.vk("GET", "/user/settings/token/caldav", token=_jwt(uid))
        if s != 200: return self.send(502, {"error": "upstream"})
        self.send(200, [{"id": t["id"], "created": t["created"]} for t in toks or []])

    def do_POST(self):
        if self._drive("POST"): return
        if self._projects("POST"): return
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
        if not ai_on(): return self.send(501, {"error": "no ai"})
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
        if self._projects("PUT"): return
        if self.path == "/sort-prefs":
            uid = self._who()
            if not uid: return
            if not ai_on(): return self.send(501, {"error": "no ai"})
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
