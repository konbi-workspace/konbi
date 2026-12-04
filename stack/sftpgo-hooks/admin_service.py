"""konbi's Admin service: people and their accounts (bulwark-admin, SPEC.md).

Port 8005, internal (Bulwark's proxy only). A key from provision.py ("admin/service") names
the administrator; this asks LLDAP on every call whether that person is still in
lldap_admin. Port 8006 is public (Caddy, mail.<domain>/invite/...): where a person sets
their password from the invitation link. This container alone holds the LLDAP
administrator's password.
  GET  /admin/whoami                    {admin: true}
  GET  /admin/people                    everyone, with what is set up
  POST /admin/people                    invite: make the account and its parts, a one-time link
  PUT  /admin/people/<uid>              names, groups, addresses
  POST /admin/people/<uid>/disable | enable | invite
  DELETE /admin/people/<uid>            {confirm: <uid>}
  GET|POST /admin/groups                list; {name}: a new group   (admin_groups.py)
  PUT|DELETE /admin/groups/<id>         {name?, mail?, aliases?}; {confirm: <name>}
  PUT  /admin/groups/<id>/members       {add: [uid], remove: [uid]}
  GET|PUT /admin/defaults, GET /admin/journal
"""
import html, json, os, re, secrets, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote

import admin_groups, admin_quota, brand, admin_store as store
from admin_lldap import Error, Lldap

KEYS = os.environ.get("ADMIN_KEYS", "/keys/admin-keys.json")
DOMAIN = os.environ.get("MAIL_DOMAIN", "")
WEBMAIL = os.environ.get("KONBI_WEBMAIL_URL", "").rstrip("/")
ADMIN_GROUP = "lldap_admin"
UID_RE = re.compile(r"^[a-z][a-z0-9._-]{1,31}$")
OUTSIDE_RE = re.compile(r"^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$")
# Not for a person: addresses with a meaning, and the service accounts.
RESERVED = {"admin", "root", "postmaster", "webmaster", "info", "abuse", "noreply", "no-reply", brand.TEAM, "changeme",
            "stalwart", "authelia", "sftpgo", "webmail-signin", "directory-sync", "group-albums", "mailer"}
SERVICE_ACCOUNTS = {"admin", "stalwart", "authelia", "sftpgo", "webmail-signin", "directory-sync", "group-albums", "mailer"}
SYSTEM_GROUPS = {"lldap_admin", "lldap_password_manager", "lldap_strict_readonly"}
GROUP_RE = re.compile(r"^[^\W_][\w .'&()-]{0,63}$")
MIN_PASSWORD = 10
_lock = threading.Lock()

class Steps:
    """The parts of an account other than LLDAP's. Each is idempotent and raises on failure."""
    def mailbox(self, uid, mail):
        import smtplib
        s = smtplib.SMTP(os.environ.get("STALWART_HOST", "stalwart"), 25, timeout=20)
        try:
            s.ehlo(); s.mail("<>"); code, _ = s.rcpt(mail); s.rset()
            if code != 250: raise RuntimeError(f"mail server refused {mail}: {code}")
        finally:
            try: s.quit()
            except Exception: pass
    def drive(self, uid, mail):
        import connect; connect.issue_key(uid, mail, name="Admin set-up")
    def photos(self, uid, mail):
        import hooks; from immich_connect import ImmichBackend
        info = hooks.lookup(uid)
        if not info: raise RuntimeError("not in the directory yet")
        ImmichBackend().issue(uid, info, name="Admin set-up")

STEP_NAMES = ("ldap", "mail", "drive", "photos", "invite")

def valid_person(f, existing):
    """The fields of an invitation, checked; (uid, clean) or raises Error."""
    first, last = str(f.get("first", "")).strip(), str(f.get("last", "")).strip()
    if not first or not last or len(first) > 60 or len(last) > 60 or re.search(r"[\x00-\x1f]", first + last): raise Error("bad name")
    uid = str(f.get("uid", "")).strip().lower()
    if not uid: uid = re.sub(r"[^a-z0-9.]", "", f"{first}.{last}".lower()).strip(".")
    if not UID_RE.match(uid) or uid in RESERVED: raise Error("bad username")
    if uid in existing: raise Error("username taken", 409)
    outside = str(f.get("outside", "")).strip().lower()
    if not OUTSIDE_RE.match(outside) or len(outside) > 120 or outside.endswith("@" + DOMAIN): raise Error("bad outside address")
    return uid, {"name": f"{first} {last}", "outside": outside}

def clean_groups(groups, known):
    """The groups that exist, once each; never LLDAP's two service roles."""
    out = []
    for g in groups or []:
        if g in known and g not in out and g not in ("lldap_password_manager", "lldap_strict_readonly"): out.append(g)
    return out

def clean_aliases(values, uid, taken):
    out = []
    for v in values or []:
        a = str(v).strip().lower()
        if "@" not in a: a = f"{a}@{DOMAIN}"
        local = a.split("@")[0]
        if not a.endswith("@" + DOMAIN) or not re.match(r"^[a-z0-9._-]{1,64}$", local) or local in RESERVED and local != uid: raise Error("bad address")
        if a in taken: raise Error("address taken", 409)
        if a not in out: out.append(a)
    if len(out) > 5: raise Error("too many addresses")
    return out

class Admin(admin_groups.Groups):
    domain, reserved = DOMAIN, RESERVED

    def __init__(self, lldap=None, steps=None, mail=None, servers=None, mailer=None, shares=None):
        self.shares = shares or admin_groups.Shares()
        self.ldap = lldap or Lldap()
        self.steps = steps or Steps()
        self.servers = servers or admin_quota.Servers()
        self.mail = mail   # fn(to, subject, body) or None: the link is shown to the administrator instead
        self._seen = {}
        self._tries = {}
        self.mailer = mailer      # fn(to, subject, body): sends the reset link by itself (invitations are the administrator's own messages)
        self._asked = {}

    def is_admin(self, uid):
        t, ok = self._seen.get(uid, (0, False))
        if time.time() - t < 30: return ok
        p = self.ldap.person(uid)
        ok = bool(p and ADMIN_GROUP in p["groups"])
        self._seen[uid] = (time.time(), ok)
        return ok

    def view(self, p, admins=None):
        m = store.meta(p["uid"])
        state = m.get("state") or "active"
        total = m.get("total")          # None: nobody set a space for this person (made before Admin): no limit is applied
        usage = m.get("usage") or {}
        used = {"mail": None, "drive": (usage.get("used") or {}).get("drive"), "photos": (usage.get("used") or {}).get("photos")}
        return {**p, "outside": p["outside"], "state": state, "space": {"total": total, "used": used, "at": usage.get("at")},
                "steps": m.get("steps") or {s: "done" for s in STEP_NAMES}, "invited": m.get("invited") or p["created"],
                "last": m.get("last"), "admin": ADMIN_GROUP in p["groups"]}

    def people(self):
        return [self.view(p) for p in self.ldap.people() if not self.is_service(p)]

    def is_service(self, p): return p["uid"] in SERVICE_ACCOUNTS or p["mail"].split("@")[-1].startswith("service.")

    # --- changes ---
    def invite(self, who, f):
        everyone = self.ldap.people()
        uid, clean = valid_person(f, {p["uid"] for p in everyone})
        known = {g["name"] for g in self.ldap.groups()}
        groups = clean_groups(f.get("groups", store.defaults()["groups"]), known)
        taken = admin_groups.taken_addresses(everyone, self.ldap.groups())
        if f"{uid}@{DOMAIN}" in taken: raise Error("username taken", 409)
        aliases = clean_aliases(f.get("aliases"), uid, taken)
        total = self.total_from(f.get("total"))
        mail = f"{uid}@{DOMAIN}"
        store.journal_add(who, "invite", uid, f"invited, invitation for {clean['outside']}")
        self.ldap.create(uid, mail, clean["name"], clean["outside"], aliases)
        store.set_meta(uid, state="invited", total=total, invited=time.strftime("%Y-%m-%d"), steps={"ldap": "done", "mail": "waiting", "drive": "waiting", "photos": "waiting", "invite": "waiting"})
        self._groups(uid, groups, who)
        return self.finish(who, uid, send=True)

    @staticmethod
    def total_from(value):
        try: v = float(value) if value is not None else store.defaults()["total"]
        except (TypeError, ValueError): raise Error("bad space")
        if not 0.1 <= v <= 1000: raise Error("bad space")
        return v

    def sync_space(self, uid):
        """Measure what the person holds and set each server's limit (admin_quota.py)."""
        p = self.ldap.person(uid)
        if not p or "files" not in p["groups"]: return
        total = store.meta(uid).get("total")
        if not total: return
        store.set_meta(uid, usage=admin_quota.sync_person(self.servers, uid, p["mail"], total))

    def sync_all(self):
        for p in self.ldap.people():
            m = store.meta(p["uid"])
            if self.is_service(p) or m.get("state") == "disabled" or not m.get("total"): continue
            try: self.sync_space(p["uid"])
            except Exception as e: print(f"space {p['uid']}: {type(e).__name__}: {str(e)[:120]}", flush=True)

    def _groups(self, uid, wanted, who):
        by = {g["name"]: g for g in self.ldap.groups()}
        have = {g for g, v in by.items() if uid in v["members"]}
        for g in wanted:
            if g not in have: self.ldap.add_to(uid, by[g]["id"])
        for g in have - set(wanted):
            if g in by: self.ldap.remove_from(uid, by[g]["id"])

    def finish(self, who, uid, send=False):
        """Run the steps that aren't done; the invitation last. Returns the person and, when
        nobody sent the link by mail, the link itself (shown once)."""
        p = self.ldap.person(uid)
        if not p: raise Error("not found", 404)
        steps = dict(store.meta(uid).get("steps") or {})
        for name in ("mail", "drive", "photos"):
            if steps.get(name) == "done": continue
            if name in ("drive", "photos") and "files" not in p["groups"]: steps[name] = "done"; continue
            if name == "mail" and "mail" not in p["groups"]: steps[name] = "done"; continue
            try: getattr(self.steps, "mailbox" if name == "mail" else name)(uid, p["mail"]); steps[name] = "done"
            except Exception as e:
                steps[name] = "failed"; store.journal_add(who, "failure", uid, f"{name} step failed: {str(e)[:120]}")
        link = None
        if steps.get("invite") != "done" and send and all(steps.get(n) == "done" for n in ("mail", "drive", "photos")):
            link = self.new_link(uid)
            steps["invite"] = "done" if not self.mail else steps["invite"]
            if self.mail:
                try:
                    self.mail(p["outside"], *self.invitation(p, link)); steps["invite"] = "done"; link = None
                except Exception as e: store.journal_add(who, "failure", uid, f"invitation mail failed: {str(e)[:120]}")
            else: steps["invite"] = "done"
        store.set_meta(uid, steps=steps)
        if all(steps.get(n) == "done" for n in ("drive", "photos")):
            try: self.sync_space(uid)
            except Exception as e: store.journal_add(who, "failure", uid, f"space limits not set: {str(e)[:120]}")
        person = self.view(self.ldap.person(uid))
        return {"person": person, "link": link, "message": self.message(who, p, link) if link else None}

    def new_link(self, uid):
        return f"{WEBMAIL}/invite/{store.make_invite(uid, store.defaults()['inviteDays'])}"

    def invitation(self, p, link, sender=""):
        """(subject, text) of the invitation, from the administrator who sends it."""
        days = store.defaults()["inviteDays"]
        return (f"Your {brand.NAME} account", f"Hello {p['name'].split()[0]},\n\nan account was made for you: {p['mail']}.\nChoose your password here (the link works once, for {days} days):\n\n{link}\n\nWith it you sign in at {WEBMAIL}.\n\n{sender or brand.NAME}")

    def message(self, who, p, link):
        """The invitation as the administrator's own message: the webmail's composer opens with
        it, and the administrator presses Send. Nothing is sent from here."""
        sender = (self.ldap.person(who) or {}).get("name", "")
        subject, text = self.invitation(p, link, sender)
        return {"to": p["outside"], "subject": subject, "body": text}

    def update(self, who, uid, f):
        p = self.ldap.person(uid)
        if not p: raise Error("not found", 404)
        everyone = self.ldap.people()
        known = {g["name"] for g in self.ldap.groups()}
        if "groups" in f:
            wanted = clean_groups(f["groups"], known)
            if ADMIN_GROUP in p["groups"] and ADMIN_GROUP not in wanted and self.admin_count(everyone) <= 1: raise Error("last administrator", 409)
            store.journal_add(who, "access", uid, "groups: " + ", ".join(wanted))
            self._groups(uid, wanted, who)
        if "aliases" in f:
            taken = admin_groups.taken_addresses(everyone, self.ldap.groups(), but_person=uid) | {p["mail"]}
            aliases = clean_aliases(f["aliases"], uid, taken)
            store.journal_add(who, "access", uid, "addresses: " + (", ".join(aliases) or "none"))
            self.ldap.update(uid, aliases=aliases)
        if "outside" in f:
            o = str(f["outside"]).strip().lower()
            if not OUTSIDE_RE.match(o) or o.endswith("@" + DOMAIN): raise Error("bad outside address")
            store.journal_add(who, "account", uid, f"outside address changed to {o}"); self.ldap.update(uid, outside=o)
        if "name" in f and str(f["name"]).strip():
            store.journal_add(who, "account", uid, "name changed"); self.ldap.update(uid, name=str(f["name"]).strip()[:120])
        if "total" in f:
            total = self.total_from(f["total"])
            store.journal_add(who, "storage", uid, f"space: {total:g} GB for mail, files and photos together")
            store.set_meta(uid, total=total)
            try: self.sync_space(uid)
            except Exception as e: store.journal_add(who, "failure", uid, f"space limits not set: {str(e)[:120]}")
        return self.view(self.ldap.person(uid))

    def admin_count(self, everyone): return sum(1 for p in everyone if ADMIN_GROUP in p["groups"])

    def disable(self, who, uid):
        p = self.ldap.person(uid)
        if not p: raise Error("not found", 404)
        if uid == who: raise Error("not yourself", 409)
        if ADMIN_GROUP in p["groups"] and self.admin_count(self.ldap.people()) <= 1: raise Error("last administrator", 409)
        store.journal_add(who, "disable", uid, "disabled; groups removed, password made unusable")
        store.set_meta(uid, state="disabled", groupsBefore=p["groups"])
        self._groups(uid, [], who)
        self.ldap.set_password(uid, secrets.token_urlsafe(40))
        self._seen.pop(uid, None)
        return self.view(self.ldap.person(uid))

    def enable(self, who, uid):
        p = self.ldap.person(uid)
        if not p: raise Error("not found", 404)
        before = store.meta(uid).get("groupsBefore") or store.defaults()["groups"]
        known = {g["name"] for g in self.ldap.groups()}
        store.journal_add(who, "account", uid, "enabled; groups restored, a new link to choose a password")
        self._groups(uid, clean_groups(before, known), who)
        store.set_meta(uid, state="invited")
        return self._mail_link(who, uid)

    def reinvite(self, who, uid):
        p = self.ldap.person(uid)
        if not p: raise Error("not found", 404)
        store.journal_add(who, "invite", uid, "new link to choose a password")
        return self._mail_link(who, uid)

    def _mail_link(self, who, uid):
        p = self.ldap.person(uid); link = self.new_link(uid)
        if self.mail and p["outside"]:
            self.mail(p["outside"], *self.invitation(p, link, (self.ldap.person(who) or {}).get("name", ""))); return {"person": self.view(p), "link": None, "message": None}
        return {"person": self.view(p), "link": link, "message": self.message(who, p, link)}

    def delete(self, who, uid, confirm):
        p = self.ldap.person(uid)
        if not p: raise Error("not found", 404)
        if confirm != uid: raise Error("type the username")
        if uid == who: raise Error("not yourself", 409)
        if ADMIN_GROUP in p["groups"] and self.admin_count(self.ldap.people()) <= 1: raise Error("last administrator", 409)
        store.journal_add(who, "delete", uid, "deleted; mail, files and photos are kept for 30 days")
        self._groups(uid, [], who)
        self.ldap.delete(uid)
        store.drop_meta(uid)
        return {"ok": True}

    def change_password(self, uid, f):
        """A person changes their own password: the current one is checked first, and tries are
        limited (a stolen key must not guess it)."""
        now = time.time()
        tries = [t for t in self._tries.get(uid, []) if now - t < 600]
        if len(tries) >= 5: raise Error("too many tries", 429)
        cur, new = str(f.get("current", "")), str(f.get("new", ""))
        if len(new) < MIN_PASSWORD or len(new) > 200: raise Error("password too short" if len(new) < MIN_PASSWORD else "bad password")
        if new == cur: raise Error("same password")
        if not self.ldap.check_password(uid, cur):
            self._tries[uid] = tries + [now]; raise Error("wrong password", 403)
        self._tries[uid] = []
        store.journal_add(uid, "account", uid, "changed their own password")
        self.ldap.set_password(uid, new)
        return {"ok": True}

    RESET_HOURS = 1

    def forgot(self, who, ip=""):
        """"I forgot my password": a one-time link goes to the person's outside address. The
        answer never says whether anyone matched. Returns True when mail was sent."""
        key = str(who or "").strip().lower()
        if not key or len(key) > 120 or not self.mailer: return False
        now = time.time()
        for k in (key, "ip:" + ip):
            self._asked[k] = [t for t in self._asked.get(k, []) if now - t < 3600]
        if len(self._asked[key]) >= 3 or len(self._asked["ip:" + ip]) >= 10: return False
        self._asked[key].append(now); self._asked["ip:" + ip].append(now)
        found = [p for p in self.ldap.people() if not self.is_service(p) and key in (p["uid"], p["mail"].lower(), *[a.lower() for a in p["aliases"]])]
        if len(found) != 1: return False
        p = found[0]
        if not p["outside"] or store.meta(p["uid"]).get("state") == "disabled": return False
        link = f"{WEBMAIL}/invite/{store.make_invite(p['uid'], self.RESET_HOURS / 24)}"
        store.journal_add(p["uid"], "account", p["uid"], "asked for a new password (link sent to the outside address)")
        self.mailer(p["outside"], f"Your {brand.NAME} password", (
            f"Hello {p['name'].split()[0]},\n\nsomeone asked to reset the password of {p['mail']}. If it was you, choose a new one here (the link works once, for {self.RESET_HOURS} hour):\n\n{link}\n\n"
            f"If it was not you, ignore this message: nothing changes.\n\n{brand.NAME}"))
        return True

    def set_password(self, token, password):
        if len(password) < MIN_PASSWORD or len(password) > 200: raise Error("password too short" if len(password) < MIN_PASSWORD else "bad password")
        uid = store.use_invite(token)
        if not uid: raise Error("link expired", 410)
        store.journal_add(uid, "account", uid, "chose a password")
        self.ldap.set_password(uid, password)
        store.set_meta(uid, state="active")
        return uid

# --- HTTP ---
def _holder(header):
    m = re.match(r"Bearer\s+(\S+)$", header or "")
    if not m: return None
    try:
        with open(KEYS) as f: v = json.load(f).get(m.group(1))
    except (OSError, ValueError): return None
    uid, _, purpose = str(v or "").partition("|")
    return (uid, purpose) if uid and purpose in ("admin", "account") else None

class Handler(BaseHTTPRequestHandler):
    server_version = "konbi-admin"
    admin = None

    def log_request(self, code="-", size="-"):
        if self.path != "/healthz": self.log_message('"%s %s" %s', self.command, self.path.split("?", 1)[0], getattr(code, "value", code))

    def send(self, code, body=None):
        raw = json.dumps(body).encode() if body is not None else b""
        self.send_response(code)
        if body is not None: self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw))); self.send_header("Cache-Control", "no-store"); self.end_headers(); self.wfile.write(raw)

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > 16 * 1024: raise Error("too big", 413)
        try: return json.loads(self.rfile.read(n) or b"{}")
        except ValueError: raise Error("bad json")

    def route(self):
        if self.path == "/healthz": return self.send(200, {"ok": True})
        held = _holder(self.headers.get("Authorization"))
        if not held: return self.send(401, {"error": "unknown key"})
        uid, purpose = held
        a = self.admin
        path = self.path.split("?", 1)[0].rstrip("/")
        parts = path.split("/")[1:]       # admin, people, <uid>, <action>
        m, p = self.command, parts[1:]
        if parts[:1] == ["account"]:      # one's own: a key made for the Password page, nothing else
            if purpose != "account": return self.send(403, {"error": "not for this key"})
            try:
                if m == "POST" and p == ["password"]: return self.send(200, a.change_password(uid, self.body()))
                return self.send(404, {"error": "not found"})
            except Error as e: return self.send(e.status, {"error": e.code})
            except Exception as e:
                self.log_message("account: %s", type(e).__name__); return self.send(502, {"error": "upstream"})
        if purpose != "admin": return self.send(403, {"error": "not for this key"})
        if not a.is_admin(uid): return self.send(403, {"error": "not an administrator"})
        if parts[:1] != ["admin"]: return self.send(404, {"error": "not found"})
        try:
            if m == "GET" and p == ["whoami"]: return self.send(200, {"admin": True, "uid": uid})
            if m == "GET" and p == ["people"]: return self.send(200, a.people())
            if m == "POST" and p == ["people"]:
                with _lock: return self.send(200, a.invite(uid, self.body()))
            if p[:1] == ["people"] and len(p) >= 2:
                target = unquote(p[1])
                if not UID_RE.match(target): return self.send(404, {"error": "not found"})
                if m == "PUT" and len(p) == 2: return self.send(200, a.update(uid, target, self.body()))
                if m == "DELETE" and len(p) == 2: return self.send(200, a.delete(uid, target, self.body().get("confirm")))
                if m == "POST" and len(p) == 3 and p[2] == "disable": return self.send(200, a.disable(uid, target))
                if m == "POST" and len(p) == 3 and p[2] == "enable": return self.send(200, a.enable(uid, target))
                if m == "POST" and len(p) == 3 and p[2] == "invite": return self.send(200, a.reinvite(uid, target))
                if m == "POST" and len(p) == 3 and p[2] == "retry": return self.send(200, a.finish(uid, target, send=False))
            if m == "GET" and p == ["groups"]: return self.send(200, a.groups())
            if m == "POST" and p == ["groups"]:
                with _lock: return self.send(200, a.create_group(uid, self.body()))
            if p[:1] == ["groups"] and len(p) >= 2:
                if not re.fullmatch(r"\d{1,9}", p[1]): return self.send(404, {"error": "not found"})
                gid = int(p[1])
                with _lock:
                    if m == "PUT" and len(p) == 2: return self.send(200, a.change_group(uid, gid, self.body()))
                    if m == "DELETE" and len(p) == 2: return self.send(200, a.delete_group(uid, gid, self.body().get("confirm")))
                    if m == "PUT" and p[2:] == ["members"]: return self.send(200, a.set_members(uid, gid, self.body()))
            if m == "GET" and p == ["defaults"]: return self.send(200, {**store.defaults(), "domain": DOMAIN})
            if m == "PUT" and p == ["defaults"]: store.journal_add(uid, "account", "defaults", "defaults changed"); return self.send(200, store.set_defaults(self.body()))
            if m == "GET" and p == ["journal"]: return self.send(200, store.journal())
            return self.send(404, {"error": "not found"})
        except Error as e: return self.send(e.status, {"error": e.code})
        except Exception as e:
            self.log_message("admin: %s: %s", type(e).__name__, str(e)[:200]); return self.send(502, {"error": "upstream"})

    do_GET = do_POST = do_PUT = do_DELETE = route

PAGE = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><link rel="icon" href="/favicon.ico"><title>%BRAND%</title><style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font:16px/1.5 system-ui,sans-serif;background:#0f172a;color:#e2e8f0}
main{width:min(380px,92vw);background:#1e293b;border-radius:14px;padding:28px}h1{font-size:20px;margin:0 0 8px}p{color:#94a3b8;margin:0 0 18px}
input{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:8px;border:1px solid #475569;background:#0f172a;color:inherit;font:inherit;margin-bottom:12px}
button{width:100%;padding:11px;border:0;border-radius:8px;background:#6366f1;color:#fff;font:inherit;font-weight:600;cursor:pointer}.e{color:#fca5a5}</style></head>
<body><main>@@</main></body></html>"""

class InviteHandler(BaseHTTPRequestHandler):
    """Port 8006: the page behind an invitation link."""
    server_version = "konbi-invite"
    admin = None
    tries = {}

    def log_request(self, code="-", size="-"):
        if self.path != "/healthz": self.log_message('"%s /invite/..." %s', self.command, getattr(code, "value", code))

    def page(self, code, inner, fresh=False):
        """`fresh`: the browser forgets every sign-in of this site (cookies, storage), so that
        whoever was signed in there before (the administrator who invited, on the same computer)
        is not the person who lands in the webmail next."""
        raw = PAGE.replace("%BRAND%", html.escape(brand.NAME)).replace("@@", inner).encode()
        self.send_response(code); self.send_header("Content-Type", "text/html; charset=utf-8"); self.send_header("Content-Length", str(len(raw)))
        if fresh: self.send_header("Clear-Site-Data", '"cache", "cookies", "storage"')
        self.send_header("Cache-Control", "no-store"); self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; frame-ancestors 'none'")
        self.end_headers(); self.wfile.write(raw)

    def forgot_form(self, note=""):
        name = html.escape(brand.NAME)
        return (f'<h1>Forgot your password? / Mot de passe oublié ?</h1><p>Enter your username or your {name} address. If an outside address is on file, a link to choose a new password is sent there. / '
                f'Entrez votre identifiant ou votre adresse {name} : un lien pour choisir un nouveau mot de passe est envoyé à l\'adresse extérieure connue.</p>' +
                (f'<p>{html.escape(note)}</p>' if note else '') +
                '<form method="post" action="/forgot"><input name="who" placeholder="username or name@..." autocomplete="username" required autofocus maxlength="120"><button>Send the link / Envoyer le lien</button></form>')

    def token(self):
        m = re.match(r"^/invite/([A-Za-z0-9_-]{20,80})$", self.path.split("?", 1)[0])
        return m.group(1) if m else None

    def form(self, error=""):
        return (f'<h1>Welcome to {html.escape(brand.NAME)}</h1><p>Choose a password for your account.</p>' + (f'<p class="e">{html.escape(error)}</p>' if error else "") +
                '<form method="post"><input type="password" name="password" placeholder="Password (10 characters or more)" autocomplete="new-password" minlength="10" required autofocus>'
                '<input type="password" name="again" placeholder="Again" autocomplete="new-password" minlength="10" required><button>Save and sign in</button></form>')

    def do_GET(self):
        if self.path == "/healthz": return self.page(200, "ok")
        if self.path.split("?", 1)[0] == "/forgot": return self.page(200, self.forgot_form())
        t = self.token()
        if t and store.peek_invite(t): return self.page(200, self.form())
        self.page(410, "<h1>This link no longer works</h1><p>It was used, or it expired. Ask for a new one.</p>")

    def do_POST(self):
        if self.path.split("?", 1)[0] == "/forgot": return self.forgot_post()
        t = self.token(); ip = self.headers.get("X-Forwarded-For", self.client_address[0]).split(",")[0].strip()
        now = time.time(); self.tries[ip] = [x for x in self.tries.get(ip, []) if now - x < 600] + [now]
        if len(self.tries[ip]) > 20: return self.page(429, "<h1>Too many tries</h1><p>Wait a few minutes.</p>")
        if not t or not store.peek_invite(t): return self.page(410, "<h1>This link no longer works</h1><p>It was used, or it expired. Ask for a new one.</p>")
        from urllib.parse import parse_qs
        n = min(int(self.headers.get("Content-Length") or 0), 4096)
        f = parse_qs(self.rfile.read(n).decode("utf-8", "replace"))
        pw, again = (f.get("password") or [""])[0], (f.get("again") or [""])[0]
        if pw != again: return self.page(400, self.form("The two passwords differ."))
        if len(pw) < MIN_PASSWORD: return self.page(400, self.form("The password needs 10 characters or more."))
        try: self.admin.set_password(t, pw)
        except Error as e: return self.page(400, self.form(e.code))
        except Exception as e:
            self.log_message("invite: %s", type(e).__name__); return self.page(502, "<h1>That did not work</h1><p>Try again in a moment.</p>")
        link = html.escape(WEBMAIL + "/", quote=True)
        self.page(200, f'<h1>Your password is saved</h1><p>You are signed out of any other account in this browser. Sign in with your new password.</p><p><a href="{link}" style="color:#a5b4fc">Sign in to {html.escape(brand.NAME)}</a></p>', fresh=True)

def _forgot_post(self):
    from urllib.parse import parse_qs
    ip = self.headers.get("X-Forwarded-For", self.client_address[0]).split(",")[0].strip()
    n = min(int(self.headers.get("Content-Length") or 0), 2048)
    who = (parse_qs(self.rfile.read(n).decode("utf-8", "replace")).get("who") or [""])[0]
    try: self.admin.forgot(who, ip)
    except Exception as e: self.log_message("forgot: %s", type(e).__name__)
    # the same answer whoever matched
    self.page(200, "<h1>Check your mail / Vérifiez votre messagerie</h1><p>If this account has an outside address on file, a link was sent there. It works once, for one hour. / "
                   "Si ce compte a une adresse extérieure connue, un lien y a été envoyé. Il fonctionne une fois, pendant une heure.</p>")
InviteHandler.forgot_post = _forgot_post

def serve():
    import directory
    threading.Thread(target=directory.loop, daemon=True).start()        # who finds whom in Contacts
    admin = Admin(mailer=make_mailer())
    try: admin.ldap.ensure_schema()
    except Exception as e: print(f"schema: {e}", flush=True)
    Handler.admin = InviteHandler.admin = admin
    threading.Thread(target=lambda: ThreadingHTTPServer(("0.0.0.0", 8006), InviteHandler).serve_forever(), daemon=True).start()
    def loop():
        time.sleep(30)
        while True:
            try: admin.sync_all()
            except Exception as e: print(f"space round: {e}", flush=True)
            time.sleep(int(os.environ.get("SPACE_SECONDS", "300")))
    threading.Thread(target=loop, daemon=True).start()
    ThreadingHTTPServer(("0.0.0.0", 8005), Handler).serve_forever()

def make_mailer():
    """Sends the invitation through Stalwart as the mailer account; None until it is set up."""
    user, pw = os.environ.get("MAILER_USER"), os.environ.get("MAILER_PASSWORD")
    if not (user and pw): return None
    def send(to, subject, text):
        import smtplib, ssl
        from email.message import EmailMessage
        from email.utils import formataddr
        m = EmailMessage(); m["From"] = formataddr((brand.NAME, user)); m["To"] = to; m["Subject"] = subject; m.set_content(text)
        ctx = ssl.create_default_context(); ctx.check_hostname = False; ctx.verify_mode = ssl.CERT_NONE   # inside the stack: Stalwart's own certificate
        with smtplib.SMTP_SSL(os.environ.get("STALWART_HOST", "stalwart"), 465, context=ctx, timeout=30) as s:
            s.login(user, pw); s.send_message(m)
    return send

if __name__ == "__main__":
    serve()
