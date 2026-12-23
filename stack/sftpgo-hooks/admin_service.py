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
  GET  /admin/second-factors            each person's authenticator app and security keys (admin_mfa.py)
  POST /admin/people/<uid>/second-factor/reset   {confirm: <uid>}: they set one up again at next sign-in
  GET|POST /account/games/wordsearch    the daily ranking (admin_games.py), with a key of purpose "games"
  GET  /admin/mail[/queue|/spam|/security|/reports]   the mail server (admin_mail.py)
  PUT  /admin/mail/spam | /admin/mail/security; POST /admin/mail/spam/update-rules
  POST /admin/mail/queue/<id>/retry, DELETE /admin/mail/queue/<id>
  POST /admin/mail/blocked | /admin/mail/allowed {address, days?}; DELETE /admin/mail/blocked/<id> | allowed/<id>
  GET|PUT /admin/apps[/<id>]            turn an app on or off for the team (admin_apps.py)
  GET  /admin/files/connections|space|folders|blocked   the file server (admin_files.py)
  DELETE /admin/files/connections/<id> | /admin/files/blocked/<id>; POST /admin/files/folders/<name>/test
"""
import base64, hashlib, html, json, os, re, secrets, threading, time, urllib.request
import notes
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote

import admin_apps, admin_files, admin_games, admin_groups, admin_signup, admin_mail, admin_mfa, admin_quota, brand, directory, admin_store as store
from admin_lldap import Error, Lldap

KEYS = os.environ.get("ADMIN_KEYS", "/keys/admin-keys.json")
DOMAIN = os.environ.get("MAIL_DOMAIN", "")
WEBMAIL = os.environ.get("KONBI_WEBMAIL_URL", "").rstrip("/")
# Signing in at once after choosing a password: Authelia as the stack reaches it, and its public
# name (what it takes the request for). Both empty: the person signs in themselves.
AUTHELIA_URL = os.environ.get("AUTHELIA_URL", "").rstrip("/")
AUTHELIA_HOST = os.environ.get("AUTHELIA_HOST", "")
# The servers' own consoles, as tiles of Home's Administration section (each its own sign-in).
CONSOLES = [{"id": k, "url": os.environ.get(v, "")} for k, v in (("stalwart", "STALWART_ADMIN_URL"), ("sftpgo", "SFTPGO_ADMIN_URL"))]
ADMIN_GROUP = "lldap_admin"
UID_RE = re.compile(r"^[a-z][a-z0-9._-]{1,31}$")
OUTSIDE_RE = re.compile(r"^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$")
# Not for a person: addresses with a meaning, and the service accounts.
RESERVED = {"admin", "root", "postmaster", "webmaster", "info", "abuse", "noreply", "no-reply", brand.TEAM, "changeme",
            "stalwart", "authelia", "sftpgo", "webmail-signin", "directory-sync", "group-albums", "mailer", "mail-admin", "konbi-backups", "backup-reader", "booking", "import-writer"}
SERVICE_ACCOUNTS = {"admin", "stalwart", "authelia", "sftpgo", "webmail-signin", "directory-sync", "group-albums", "mailer", "mail-admin", "konbi-backups", "backup-reader", "booking", "import-writer"}
SYSTEM_GROUPS = {"lldap_admin", "lldap_password_manager", "lldap_strict_readonly"}
GROUP_RE = re.compile(r"^[^\W_][\w .'&()-]{0,63}$")
MIN_PASSWORD = 10
MAX_AVATAR = 100 * 1024       # bytes of a profile picture (JPEG)
_lock = threading.Lock()

# What people outside read: the invitation, the "forgot my password" mail and the page behind
# their links. The invitation is in the administrator's webmail language, the rest in the
# reader's browser's; English where it is neither.
TEXTS = {
 "en": {
  "invite.subject": "Your {brand} account",
  "invite.body": "Hello {first},\n\nan account was made for you: {mail}.\nChoose your password here (the link works once, for {days} days):\n\n{link}\n\nWith it you sign in at {webmail}.\n\n{sender}",
  "reset.subject": "Your {brand} password",
  "reset.body": "Hello {first},\n\nsomeone asked to reset the password of {mail}. If it was you, choose a new one here (the link works once, for {hours} hour):\n\n{link}\n\nIf it was not you, ignore this message: nothing changes.\n\n{brand}",
  "welcome": "Welcome to {brand}", "choose": "Choose a password for your account.", "password": "Password (10 characters or more)", "again": "Again", "save": "Save and sign in",
  "gone": "This link no longer works", "gone.text": "It was used, or it expired. Ask for a new one.",
  "tries": "Too many tries", "tries.text": "Wait a few minutes.", "differ": "The two passwords differ.", "short": "The password needs 10 characters or more.",
  "failed": "That did not work", "failed.text": "Try again in a moment.", "saved": "Your password is saved",
  "saved.text": "You are signed out of any other account in this browser. Sign in with your new password.", "signin": "Sign in to {brand}"},
 "fr": {
  "invite.subject": "Votre compte {brand}",
  "invite.body": "Bonjour {first},\n\nun compte a été créé pour vous : {mail}.\nChoisissez votre mot de passe ici (le lien fonctionne une fois, pendant {days} jours) :\n\n{link}\n\nVous vous connecterez ensuite sur {webmail}.\n\n{sender}",
  "reset.subject": "Votre mot de passe {brand}",
  "reset.body": "Bonjour {first},\n\nla réinitialisation du mot de passe de {mail} a été demandée. Si c'est vous, choisissez-en un nouveau ici (le lien fonctionne une fois, pendant {hours} heure) :\n\n{link}\n\nSi ce n'est pas vous, ignorez ce message : rien ne change.\n\n{brand}",
  "welcome": "Bienvenue sur {brand}", "choose": "Choisissez un mot de passe pour votre compte.", "password": "Mot de passe (10 caractères ou plus)", "again": "Encore une fois", "save": "Enregistrer et se connecter",
  "gone": "Ce lien ne fonctionne plus", "gone.text": "Il a déjà servi ou il a expiré. Demandez-en un nouveau.",
  "tries": "Trop d'essais", "tries.text": "Attendez quelques minutes.", "differ": "Les deux mots de passe sont différents.", "short": "Le mot de passe doit faire au moins 10 caractères.",
  "failed": "Cela n'a pas fonctionné", "failed.text": "Réessayez dans un instant.", "saved": "Votre mot de passe est enregistré",
  "saved.text": "Tout autre compte ouvert dans ce navigateur est déconnecté. Connectez-vous avec votre nouveau mot de passe.", "signin": "Se connecter à {brand}"},
 "de": {
  "invite.subject": "Ihr {brand}-Konto",
  "invite.body": "Hallo {first},\n\nfür Sie wurde ein Konto angelegt: {mail}.\nWählen Sie hier Ihr Passwort (der Link funktioniert einmal, {days} Tage lang):\n\n{link}\n\nDamit melden Sie sich unter {webmail} an.\n\n{sender}",
  "reset.subject": "Ihr {brand}-Passwort",
  "reset.body": "Hallo {first},\n\nfür {mail} wurde ein neues Passwort angefordert. Waren Sie das, wählen Sie es hier (der Link funktioniert einmal, {hours} Stunde lang):\n\n{link}\n\nWaren Sie das nicht, ignorieren Sie diese Nachricht: Nichts ändert sich.\n\n{brand}",
  "welcome": "Willkommen bei {brand}", "choose": "Wählen Sie ein Passwort für Ihr Konto.", "password": "Passwort (mindestens 10 Zeichen)", "again": "Wiederholen", "save": "Speichern und anmelden",
  "gone": "Dieser Link funktioniert nicht mehr", "gone.text": "Er wurde benutzt oder ist abgelaufen. Fordern Sie einen neuen an.",
  "tries": "Zu viele Versuche", "tries.text": "Warten Sie einige Minuten.", "differ": "Die beiden Passwörter sind verschieden.", "short": "Das Passwort braucht mindestens 10 Zeichen.",
  "failed": "Das hat nicht geklappt", "failed.text": "Versuchen Sie es gleich noch einmal.", "saved": "Ihr Passwort ist gespeichert",
  "saved.text": "Andere Konten in diesem Browser wurden abgemeldet. Melden Sie sich mit Ihrem neuen Passwort an.", "signin": "Bei {brand} anmelden"},
}

def language(wanted):
    """The first language we have in a locale or an Accept-Language header; English else."""
    for part in str(wanted or "").split(","):
        code = part.strip()[:2].lower()
        if code in TEXTS: return code
    return "en"

def text(lang, key, **values):
    return TEXTS[language(lang)][key].format(brand=brand.NAME, **values)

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
        self.mail = mail   # invitations: fn(to, subject, body, reply_to=) or None: the link is shown to the administrator instead
        self._seen = {}
        self._tries = {}
        self.mailer = mailer      # fn(to, subject, body): sends the "forgot my password" link
        self._asked = {}

    def is_admin(self, uid):
        t, ok = self._seen.get(uid, (0, False))
        if time.time() - t < 30: return ok
        p = self.ldap.person(uid)
        ok = bool(p and ADMIN_GROUP in p["groups"])
        self._seen[uid] = (time.time(), ok)
        return ok

    def view(self, p, admins=None, lasts=None):
        m = store.meta(p["uid"])
        # Their last sign-in: Authelia's log, or what was kept before (the later of the two).
        seen = (lasts if lasts is not None else admin_mfa.last_sign_ins()).get(p["uid"])
        last = max([x for x in (m.get("last"), seen) if x], default=None)
        state = m.get("state") or "active"
        total = m.get("total")          # None: nobody set a space for this person (made before Admin): no limit is applied
        usage = m.get("usage") or {}
        used = {"mail": None, "drive": (usage.get("used") or {}).get("drive"), "photos": (usage.get("used") or {}).get("photos")}
        return {**p, "outside": p["outside"], "state": state, "space": {"total": total, "used": used, "at": usage.get("at")},
                "steps": m.get("steps") or {s: "done" for s in STEP_NAMES}, "invited": m.get("invited") or p["created"],
                "last": last, "admin": ADMIN_GROUP in p["groups"]}

    def people(self):
        lasts = admin_mfa.last_sign_ins()
        return [self.view(p, lasts=lasts) for p in self.ldap.people() if not self.is_service(p)]

    def second_factors(self):
        try: held = admin_mfa.factors()
        except Exception: raise Error("authelia unavailable", 503)
        none = {"app": None, "keys": 0, "keysLastUsed": None}
        return [{"uid": p["uid"], "name": p.get("name") or p["uid"], "mail": p["mail"], "state": store.meta(p["uid"]).get("state") or "active",
                 **held.get(p["uid"], none)} for p in self.ldap.people() if not self.is_service(p)]

    def reset_second_factor(self, who, uid, confirm):
        p = self.ldap.person(uid)
        if not p or self.is_service(p): raise Error("not found", 404)
        if confirm != uid: raise Error("confirm", 400)
        try: had = admin_mfa.reset(uid)
        except Exception: raise Error("authelia unavailable", 503)
        store.journal_add(who, "second-factor", uid, "second factor reset" if had else "second factor reset (there was none)")
        return {"uid": uid, "reset": had}

    def is_service(self, p): return p["uid"] in SERVICE_ACCOUNTS or p["mail"].split("@")[-1].startswith("service.")

    # --- changes ---
    def invite(self, who, f, deliver=True):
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
        return self.finish(who, uid, send=True, lang=f.get("lang"), deliver=deliver)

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

    def finish(self, who, uid, send=False, lang=None, deliver=True):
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
        link, how = None, {}
        if steps.get("invite") != "done" and send and all(steps.get(n) == "done" for n in ("mail", "drive", "photos")):
            link = self.new_link(uid)
            how = self.send_invitation(who, p, link, lang) if deliver else {}
            steps["invite"] = "failed" if how.get("mailFailed") else "done"
        store.set_meta(uid, steps=steps)
        if all(steps.get(n) == "done" for n in ("drive", "photos")):
            try: self.sync_space(uid)
            except Exception as e: store.journal_add(who, "failure", uid, f"space limits not set: {str(e)[:120]}")
        person = self.view(self.ldap.person(uid))
        # The link is shown to the administrator even when it was mailed (decision of 2026-12-15): only its
        # hash is kept, so this is the one time it can be seen.
        return {"person": person, "link": link, "message": self.message(who, p, link, lang) if link and not how.get("sentTo") else None, **how}

    def new_link(self, uid):
        return f"{WEBMAIL}/invite/{store.make_invite(uid, store.defaults()['inviteDays'])}"

    def send_invitation(self, who, p, link, lang=None):
        """Mail the link to the person's outside address; replies go to the administrator.
        {sentTo} when it left; {mailFailed} when it couldn't (the link is then shown to the
        administrator); {} where the service sends no mail."""
        if not (self.mail and p["outside"]): return {}
        sender = self.ldap.person(who) or {}
        try: self.mail(p["outside"], *self.invitation(p, link, sender.get("name", ""), lang), reply_to=sender.get("mail") or None, lang=lang)
        except Exception as e:
            store.journal_add(who, "failure", p["uid"], f"invitation mail failed: {str(e)[:120]}")
            return {"mailFailed": True}
        store.journal_add(who, "invite", p["uid"], f"invitation sent to {p['outside']}")
        return {"sentTo": p["outside"]}

    def invitation(self, p, link, sender="", lang=None):
        """(subject, text) of the invitation, from the administrator who sends it."""
        values = {"first": p["name"].split()[0], "mail": p["mail"], "days": store.defaults()["inviteDays"], "link": link, "webmail": WEBMAIL, "sender": sender or brand.NAME}
        return text(lang, "invite.subject"), text(lang, "invite.body", **values)

    def message(self, who, p, link, lang=None):
        """The invitation as the administrator's own message, when the service couldn't send it:
        the webmail's composer opens with it, and the administrator presses Send."""
        sender = (self.ldap.person(who) or {}).get("name", "")
        subject, body = self.invitation(p, link, sender, lang)
        return {"to": p["outside"], "subject": subject, "body": body}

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

    def enable(self, who, uid, lang=None):
        p = self.ldap.person(uid)
        if not p: raise Error("not found", 404)
        before = store.meta(uid).get("groupsBefore") or store.defaults()["groups"]
        known = {g["name"] for g in self.ldap.groups()}
        store.journal_add(who, "account", uid, "enabled; groups restored, a new link to choose a password")
        self._groups(uid, clean_groups(before, known), who)
        store.set_meta(uid, state="invited")
        return self._mail_link(who, uid, lang)

    def reinvite(self, who, uid, lang=None):
        p = self.ldap.person(uid)
        if not p: raise Error("not found", 404)
        store.journal_add(who, "invite", uid, "new link to choose a password")
        return self._mail_link(who, uid, lang)

    def _mail_link(self, who, uid, lang=None):
        p = self.ldap.person(uid); link = self.new_link(uid)
        how = self.send_invitation(who, p, link, lang)
        if how.get("sentTo"):
            steps = store.meta(uid).get("steps")
            if steps: store.set_meta(uid, steps={**steps, "invite": "done"})
            return {"person": self.view(self.ldap.person(uid)), "link": link, "message": None, **how}
        return {"person": self.view(p), "link": link, "message": self.message(who, p, link, lang), **how}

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

    def set_avatar(self, uid, f):
        """A person's own picture: a small JPEG (the Password app makes it square), or none."""
        value = f.get("avatar")
        if value is not None:
            try: raw = base64.b64decode(str(value), validate=True)
            except ValueError: raise Error("bad picture")
            if not raw.startswith(b"\xff\xd8\xff"): raise Error("bad picture")
            if len(raw) > MAX_AVATAR: raise Error("picture too big", 413)
        self.ldap.set_avatar(uid, value)
        store.journal_add(uid, "account", uid, "changed their picture" if value else "removed their picture")
        return {"ok": True}

    def my_avatar(self, uid):
        return {"avatar": self.ldap.avatars().get(uid)}

    def avatars(self, uid):
        """{address: picture} of the people `uid` may find: everyone, or with DIRECTORY=private only
        oneself and the members of one's groups that have an address (directory.py)."""
        pictures = self.ldap.avatars()
        seen = None
        if directory.PRIVATE:
            seen = {uid}
            for g in self.ldap.groups():
                if uid in g["members"] and g["mail"] and g["name"] not in ("mail", "files", brand.TEAM) and not g["name"].startswith("lldap_"):
                    seen.update(g["members"])
        out = {}
        for p in self.ldap.people():
            if p["uid"] in pictures and (seen is None or p["uid"] in seen):
                for address in [p["mail"], *[a if "@" in a else f"{a}@{DOMAIN}" for a in p.get("aliases") or []]]:
                    if address: out[address.lower()] = pictures[p["uid"]]
        import base64, signature                                   # the senders nobody is: konbi's logo
        for local in ("no-reply", "claude"):
            out.setdefault(f"{local}@{DOMAIN}".lower(), base64.b64encode(signature.LOGO).decode())
        return {"avatars": out}

    RESET_HOURS = 1

    def forgot(self, who, ip="", lang=None):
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
        self.mailer(p["outside"], text(lang, "reset.subject"), text(lang, "reset.body", first=p["name"].split()[0], mail=p["mail"], hours=self.RESET_HOURS, link=link), lang=lang)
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
    v = notes.read_json(KEYS, {}).get(m.group(1))
    uid, _, purpose = str(v or "").partition("|")
    return (uid, purpose) if uid and purpose in ("admin", "account", "games") else None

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

    def body(self, most=16 * 1024):
        n = int(self.headers.get("Content-Length") or 0)
        if n > most: raise Error("too big", 413)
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
        if parts[:1] == ["account"] and p[:1] == ["games"]:       # the word search's key: the daily ranking, nothing else
            if purpose != "games" or len(p) != 2: return self.send(403 if purpose != "games" else 404, {"error": "not for this key" if purpose != "games" else "not found"})
            try:
                q = dict(x.split("=", 1) for x in (self.path.split("?", 1) + [""])[1].split("&") if "=" in x)
                return self.send(200, admin_games.route(m, p[1], q, self.body, uid, lambda u: (a.ldap.person(u) or {}).get("name")))
            except Error as e: return self.send(e.status, {"error": e.code})
        if parts[:1] == ["account"]:      # one's own: a key made for the Password page, nothing else
            if purpose != "account": return self.send(403, {"error": "not for this key"})
            try:
                if m == "POST" and p == ["password"]: return self.send(200, a.change_password(uid, self.body()))
                if m == "GET" and p == ["avatar"]: return self.send(200, a.my_avatar(uid))
                if m == "POST" and p == ["avatar"]: return self.send(200, a.set_avatar(uid, self.body(2 * MAX_AVATAR)))
                if m == "GET" and p == ["avatars"]: return self.send(200, a.avatars(uid))
                return self.send(404, {"error": "not found"})
            except Error as e: return self.send(e.status, {"error": e.code})
            except Exception as e:
                self.log_message("account: %s", type(e).__name__); return self.send(502, {"error": "upstream"})
        if purpose != "admin": return self.send(403, {"error": "not for this key"})
        if not a.is_admin(uid): return self.send(403, {"error": "not an administrator"})
        if parts[:1] != ["admin"]: return self.send(404, {"error": "not found"})
        try:
            if m == "GET" and p == ["whoami"]: return self.send(200, {"admin": True, "uid": uid, "consoles": [c for c in CONSOLES if c["url"].startswith("https://")]})
            if p[:1] == ["apps"]:
                try: answer = admin_apps.route(m, p[1:], self.body)
                except admin_apps.Error as e: return self.send(e.status, {"error": e.code})
                if m == "PUT": store.journal_add(uid, "apps", p[1], f"app {'on' if answer['enabled'] else 'off'} for the team")
                return self.send(200, answer)
            if p[:1] == ["files"]:
                try: answer = admin_files.route(m, p[1:], self.body)
                except admin_files.Error as e: return self.send(e.status, {"error": e.code})
                if m == "DELETE": store.journal_add(uid, "files", "/".join(p[1:2]), f"file server: {m} {'/'.join(p[1:])}")
                return self.send(200, answer)
            if p[:1] == ["mail"]:
                try: answer = admin_mail.route(m, p[1:], self.body)
                except admin_mail.Error as e: return self.send(e.status, {"error": e.code})
                if m != "GET": store.journal_add(uid, "mail", "/".join(p[1:2]), f"mail server: {m} {'/'.join(p[1:])}")
                return self.send(200, answer)
            if m == "GET" and p == ["people"]: return self.send(200, a.people())
            if m == "GET" and p == ["second-factors"]: return self.send(200, a.second_factors())
            if m == "POST" and p == ["people"]:
                with _lock: return self.send(200, a.invite(uid, self.body()))
            if p[:1] == ["people"] and len(p) >= 2:
                target = unquote(p[1])
                if not UID_RE.match(target): return self.send(404, {"error": "not found"})
                if m == "PUT" and len(p) == 2: return self.send(200, a.update(uid, target, self.body()))
                if m == "DELETE" and len(p) == 2: return self.send(200, a.delete(uid, target, self.body().get("confirm")))
                if m == "POST" and p[2:] == ["second-factor", "reset"]:
                    with _lock: return self.send(200, a.reset_second_factor(uid, target, self.body().get("confirm")))
                if m == "POST" and len(p) == 3 and p[2] == "disable": return self.send(200, a.disable(uid, target))
                if m == "POST" and len(p) == 3 and p[2] == "enable": return self.send(200, a.enable(uid, target, self.body().get("lang")))
                if m == "POST" and len(p) == 3 and p[2] == "invite": return self.send(200, a.reinvite(uid, target, self.body().get("lang")))
                if m == "POST" and len(p) == 3 and p[2] == "retry": return self.send(200, a.finish(uid, target, send=True, lang=self.body().get("lang")))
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

PAGE = """<!doctype html><html lang="%LANG%"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><link rel="icon" href="/favicon.ico"><title>%BRAND%</title><style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font:16px/1.5 system-ui,sans-serif;background:#0f172a;color:#e2e8f0}
main{width:min(380px,92vw);background:#1e293b;border-radius:14px;padding:28px}h1{font-size:20px;margin:0 0 8px}p{color:#94a3b8;margin:0 0 18px}
input{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:8px;border:1px solid #475569;background:#0f172a;color:inherit;font:inherit;margin-bottom:12px}
button{width:100%;padding:11px;border:0;border-radius:8px;background:#6366f1;color:#fff;font:inherit;font-weight:600;cursor:pointer}.e{color:#fca5a5}</style></head>
<body><main>@@</main></body></html>"""

_tickets, _tickets_lock = {}, threading.Lock()

def authelia_login(username, password, ip):
    """Sign the person in at Authelia with the password just chosen: the session cookie it
    sets, as lines for Set-Cookie, or None (not set up, refused, down). The password goes
    nowhere else and is not kept."""
    if not AUTHELIA_URL or not AUTHELIA_HOST: return None
    body = json.dumps({"username": username, "password": password, "keepMeLoggedIn": False, "requestMethod": "GET"}).encode()
    req = urllib.request.Request(AUTHELIA_URL + "/api/firstfactor", body, {
        "Content-Type": "application/json", "X-Forwarded-Proto": "https", "X-Forwarded-Host": AUTHELIA_HOST,
        "X-Forwarded-URI": "/", **({"X-Forwarded-For": ip} if re.fullmatch(r"[0-9a-fA-F.:]+", ip or "") else {})})
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            if r.status != 200: return None
            cookies = r.headers.get_all("Set-Cookie") or []
    except Exception: return None
    return [c for c in cookies if c.startswith("authelia_session=")] or None

def ticket_make(cookies):
    """A one-time ticket, good for a minute, for the page that hands the cookie to the browser."""
    with _tickets_lock:
        now = time.time()
        for k in [k for k, (until, _) in _tickets.items() if until < now]: del _tickets[k]
        t = secrets.token_urlsafe(24); _tickets[t] = (now + 60, cookies); return t

def ticket_use(t):
    with _tickets_lock:
        until, cookies = _tickets.pop(t, (0, None))
    return cookies if until > time.time() else None

# A phone often sends the form twice. The first sending uses the link up, and the browser only
# shows the answer to the second: it must say "saved" too, not "this link is used".
_chosen, _chosen_lock = {}, threading.Lock()         # token -> (until, password digest, cookies)

def chosen_before(token, password):
    """What the same sending of a moment ago gave: (True, cookies), or (False, None)."""
    now = time.time()
    for k in [k for k, v in _chosen.items() if v[0] < now]: del _chosen[k]
    seen = _chosen.get(token)
    same = seen and secrets.compare_digest(seen[1], hashlib.sha256(password.encode()).digest())
    return (True, seen[2]) if same else (False, None)

class InviteHandler(BaseHTTPRequestHandler):
    """Port 8006: the page behind an invitation link."""
    server_version = "konbi-invite"
    admin = None
    tries = {}

    def log_request(self, code="-", size="-"):
        if self.path != "/healthz": self.log_message('"%s /invite/..." %s', self.command, getattr(code, "value", code))

    def page(self, code, inner, fresh=False, refresh=None):
        """`fresh`: the browser forgets every sign-in of this site (cookies, storage), so that
        whoever was signed in there before (the administrator who invited, on the same computer)
        is not the person who lands in the webmail next."""
        raw = PAGE.replace("%LANG%", self.lang()).replace("%BRAND%", html.escape(brand.NAME)).replace("@@", inner).encode()
        self.send_response(code); self.send_header("Content-Type", "text/html; charset=utf-8"); self.send_header("Content-Length", str(len(raw)))
        if fresh: self.send_header("Clear-Site-Data", '"cache", "cookies", "storage"')
        if refresh: self.send_header("Refresh", f"0; url={refresh}")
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

    def lang(self): return language(self.headers.get("Accept-Language"))

    def t(self, key, **values): return html.escape(text(self.lang(), key, **values))

    def note(self, code, key): return self.page(code, f'<h1>{self.t(key)}</h1><p>{self.t(key + ".text")}</p>')

    def form(self, error=""):
        return (f'<h1>{self.t("welcome")}</h1><p>{self.t("choose")}</p>' + (f'<p class="e">{html.escape(error)}</p>' if error else "") +
                f'<form method="post"><input type="password" name="password" placeholder="{self.t("password")}" autocomplete="new-password" minlength="10" required autofocus>'
                f'<input type="password" name="again" placeholder="{self.t("again")}" autocomplete="new-password" minlength="10" required><button>{self.t("save")}</button></form>')

    def do_GET(self):
        if self.path == "/healthz": return self.page(200, "ok")
        if self.path.split("?", 1)[0].startswith("/inscription"): return self.signup_get()
        if self.path.split("?", 1)[0] == "/forgot": return self.page(200, self.forgot_form())
        go = re.match(r"^/invite/go/([A-Za-z0-9_-]{20,80})$", self.path.split("?", 1)[0])
        if go: return self.signed_in(ticket_use(go.group(1)))
        t = self.token()
        if t and store.peek_invite(t): return self.page(200, self.form())
        self.note(410, "gone")

    def do_POST(self):
        if self.path.split("?", 1)[0] == "/forgot": return self.forgot_post()
        if self.path.split("?", 1)[0] == "/inscription": return self.signup_post()
        t = self.token(); ip = self.headers.get("X-Forwarded-For", self.client_address[0]).split(",")[0].strip()
        now = time.time(); self.tries[ip] = [x for x in self.tries.get(ip, []) if now - x < 600] + [now]
        if len(self.tries[ip]) > 20: return self.note(429, "tries")
        if not t: return self.note(410, "gone")
        from urllib.parse import parse_qs
        n = min(int(self.headers.get("Content-Length") or 0), 4096)
        f = parse_qs(self.rfile.read(n).decode("utf-8", "replace"))
        pw, again = (f.get("password") or [""])[0], (f.get("again") or [""])[0]
        with _chosen_lock:                             # one at a time: a second sending waits for the first
            done, cookies = chosen_before(t, pw)
            if not done:
                if not store.peek_invite(t): return self.note(410, "gone")
                if pw != again: return self.page(400, self.form(text(self.lang(), "differ")))
                if len(pw) < MIN_PASSWORD: return self.page(400, self.form(text(self.lang(), "short")))
                try: uid = self.admin.set_password(t, pw)
                except Error as e: return self.page(400, self.form(e.code))
                except Exception as e:
                    self.log_message("invite: %s", type(e).__name__); return self.note(502, "failed")
                cookies = authelia_login(uid, pw, ip)
                _chosen[t] = (time.time() + 120, hashlib.sha256(pw.encode()).digest(), cookies)
        link = html.escape(WEBMAIL + "/", quote=True)
        if cookies:
            # In two steps: this page wipes every sign-in this browser holds on the site (whoever invited,
            # on the same computer), the next hands over the new person's own.
            go = f"/invite/go/{ticket_make(cookies)}"
            return self.page(200, f'<h1>{self.t("saved")}</h1><p><a href="{go}" style="color:#a5b4fc">{self.t("signin")}</a></p>', fresh=True, refresh=go)
        self.page(200, f'<h1>{self.t("saved")}</h1><p>{self.t("saved.text")}</p><p><a href="{link}" style="color:#a5b4fc">{self.t("signin")}</a></p>', fresh=True)

    def signed_in(self, cookies):
        """Hand the browser the session Authelia made, then on to the webmail (which signs in with it)."""
        self.send_response(303); self.send_header("Location", WEBMAIL + "/")
        for c in cookies or []: self.send_header("Set-Cookie", c)
        self.send_header("Cache-Control", "no-store"); self.send_header("Referrer-Policy", "no-referrer"); self.send_header("Content-Length", "0")
        self.end_headers()

def _forgot_post(self):
    from urllib.parse import parse_qs
    ip = self.headers.get("X-Forwarded-For", self.client_address[0]).split(",")[0].strip()
    n = min(int(self.headers.get("Content-Length") or 0), 2048)
    who = (parse_qs(self.rfile.read(n).decode("utf-8", "replace")).get("who") or [""])[0]
    try: self.admin.forgot(who, ip, self.headers.get("Accept-Language"))
    except Exception as e: self.log_message("forgot: %s", type(e).__name__)
    # the same answer whoever matched
    self.page(200, "<h1>Check your mail / Vérifiez votre messagerie</h1><p>If this account has an outside address on file, a link was sent there. It works once, for one hour. / "
                   "Si ce compte a une adresse extérieure connue, un lien y a été envoyé. Il fonctionne une fois, pendant une heure.</p>")
InviteHandler.forgot_post = _forgot_post

def _signup_note(self, code, key, **v):
    L = self.headers.get("Accept-Language")
    self.page(code, f'<h1>{html.escape(admin_signup.words(L, key))}</h1><p>{html.escape(admin_signup.words(L, key + ".text", **v))}</p>')

def _signup_form(self, error="", values=None):
    L, v = self.headers.get("Accept-Language"), values or {}
    w = lambda k, **x: html.escape(admin_signup.words(L, k, **x))
    val = lambda k: html.escape(str(v.get(k, "")), quote=True)
    gb = self.signup.gb; gb = int(gb) if gb == int(gb) else gb
    return (f'<h1>{w("title")}</h1><p>{w("intro", gb=gb)}</p>' + (f'<p class="e">{html.escape(error)}</p>' if error else "") +
            f'<form method="post" action="/inscription"><input name="first" placeholder="{w("first")}" value="{val("first")}" autocomplete="given-name" required maxlength="60" autofocus>'
            f'<input name="last" placeholder="{w("last")}" value="{val("last")}" autocomplete="family-name" required maxlength="60">'
            f'<input name="uid" placeholder="{w("uid")}" value="{val("uid")}" autocomplete="off" maxlength="32" pattern="[a-z][a-z0-9._-]{{1,31}}">'
            f'<input type="email" name="outside" placeholder="{w("outside")}" value="{val("outside")}" autocomplete="email" required maxlength="120">'
            f'<input name="website" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px;width:1px">'
            f'<button>{w("send")}</button></form>')

def _signup_get(self):
    path = self.path.split("?", 1)[0]
    if not self.signup.enabled: return _signup_note(self, 404, "closed")
    if path == "/inscription": return self.page(200, _signup_form(self))
    m = re.match(r"^/inscription/confirm/([A-Za-z0-9_.-]{20,2000})$", path)
    if not m: return _signup_note(self, 404, "gone")
    try: link = self.signup.confirm(m.group(1))
    except Error as e: return _signup_note(self, e.status if hasattr(e, "status") else 410, e.code if e.code in ("full", "gone", "failed") else "failed")
    except Exception as e:
        self.log_message("signup: %s", type(e).__name__); return _signup_note(self, 502, "failed")
    self.send_response(303); self.send_header("Location", link); self.send_header("Cache-Control", "no-store"); self.send_header("Referrer-Policy", "no-referrer")
    self.send_header("Content-Length", "0"); self.end_headers()

def _signup_post(self):
    from urllib.parse import parse_qs
    ip = self.headers.get("X-Forwarded-For", self.client_address[0]).split(",")[0].strip()
    n = min(int(self.headers.get("Content-Length") or 0), 4096)
    f = {k: v[0] for k, v in parse_qs(self.rfile.read(n).decode("utf-8", "replace")).items()}
    L = self.headers.get("Accept-Language")
    if not self.signup.enabled: return _signup_note(self, 404, "closed")
    try: self.signup.request(f, ip, L)
    except Error as e:
        if e.code in ("full",): return _signup_note(self, 503, "full")
        known = ("bad name", "bad username", "username taken", "bad outside address", "too many")
        return self.page(429 if e.code == "too many" else 400, _signup_form(self, admin_signup.words(L, e.code if e.code in known else "failed"), f))
    except Exception as e:
        self.log_message("signup: %s", type(e).__name__); return _signup_note(self, 502, "failed")
    _signup_note(self, 200, "sent")
InviteHandler.signup_get, InviteHandler.signup_post = _signup_get, _signup_post

def serve():
    import directory
    threading.Thread(target=directory.loop, daemon=True).start()        # who finds whom in Contacts
    send = make_mailer()
    admin = Admin(mail=send, mailer=send)
    try: admin.ldap.ensure_schema()
    except Exception as e: print(f"schema: {e}", flush=True)
    Handler.admin = InviteHandler.admin = admin
    InviteHandler.signup = admin_signup.Signup(admin, valid_person, WEBMAIL)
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
    def send(to, subject, text, reply_to=None, lang=None):
        import smtplib, ssl
        from email.message import EmailMessage
        from email.utils import formataddr, format_datetime, make_msgid
        from datetime import datetime, timezone
        import signature
        m = EmailMessage(); m["From"] = formataddr((brand.NAME, user)); m["To"] = to; m["Subject"] = subject
        m["Date"] = format_datetime(datetime.now(timezone.utc)); m["Message-ID"] = make_msgid(domain=user.rsplit("@", 1)[-1])
        reply_to = reply_to or os.environ.get("MAIL_REPLY_TO")
        if reply_to: m["Reply-To"] = reply_to
        plain, page = signature.signed(text, lang, WEBMAIL)
        m.set_content(plain); m.add_alternative(page, subtype="html")
        m.get_payload()[1].add_related(signature.LOGO, "image", "png", cid=f"<{signature.CID}>", disposition="inline", filename="konbi.png")
        ctx = ssl.create_default_context(); ctx.check_hostname = False; ctx.verify_mode = ssl.CERT_NONE   # inside the stack: Stalwart's own certificate
        with smtplib.SMTP_SSL(os.environ.get("STALWART_HOST", "stalwart"), 465, context=ctx, timeout=30) as s:
            s.login(user, pw); s.send_message(m)
    return send

if __name__ == "__main__":
    serve()
