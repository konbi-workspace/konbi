"""Open sign-up (decision of 2026-12-15): anyone may ask for an account at mail.<domain>/inscription.

The person gives a name, an address of their own and, if they like, a username. A link goes to
that address (it proves the address is theirs); opening it makes the account: LLDAP, mailbox,
Drive and Photos, the groups mail and files plus ONE more group (SIGNUP_GROUP, e.g. the beta
testers), and SIGNUP_QUOTA_GB of space for mail, Drive and Photos together. They are then sent
straight on to choose a password. The link holds a random code only; what was typed waits here,
for the two hours the link works.

Closed unless SIGNUP_GROUP is set. Limits: 5 asks an hour per IP, 3 per address, SIGNUP_MAX_PER_DAY
accounts a day; a hidden field catches simple robots."""
import base64, hashlib, hmac, json, os, re, secrets, threading, time
import admin_store as store
from admin_lldap import Error

HOURS = 2
TEXTS = {
 "fr": {"title": "Créer un compte", "intro": "Un compte d'essai, avec {gb} Go d'espace pour le mail, les fichiers et les photos. Nous vous envoyons un lien pour confirmer votre adresse.",
        "first": "Prénom", "last": "Nom", "uid": "Identifiant souhaité (facultatif)", "outside": "Votre adresse e-mail actuelle", "send": "Recevoir le lien",
        "sent": "Vérifiez votre messagerie", "sent.text": "Si cette adresse peut recevoir un compte, un lien y a été envoyé. Il fonctionne pendant {hours} heures.",
        "closed": "Les inscriptions sont fermées", "closed.text": "Demandez une invitation à la personne qui administre ce service.",
        "full": "Inscriptions complètes pour aujourd'hui", "full.text": "Revenez demain.",
        "gone": "Ce lien ne fonctionne plus", "gone.text": "Il a expiré ou il a déjà servi. Si vous avez déjà un compte, utilisez « Mot de passe oublié ».",
        "failed": "Cela n'a pas fonctionné", "failed.text": "Réessayez dans un instant.",
        "bad name": "Entrez votre prénom et votre nom.", "bad username": "Cet identifiant n'est pas valable (lettres minuscules, chiffres, point ou tiret, 2 à 32 caractères).",
        "username taken": "Cet identifiant est déjà pris.", "bad outside address": "Cette adresse e-mail n'est pas valable.", "too many": "Trop de demandes. Réessayez plus tard.",
        "mail.subject": "Confirmez votre adresse pour {brand}",
        "mail.body": "Bonjour {first},\n\nVous avez demandé un compte {brand} : une adresse mail et un espace pour vos fichiers et vos photos, sur un serveur privé. Pour le créer, confirmez votre adresse avec le lien ci-dessous ; il fonctionne pendant {hours} heures.\n\n{link}\n\nVous recevez ce message parce que votre adresse a été saisie sur {site}. Si ce n'est pas vous, ignorez-le : aucun compte ne sera créé."},
 "en": {"title": "Create an account", "intro": "A trial account, with {gb} GB of space for mail, files and photos. We send you a link to confirm your address.",
        "first": "First name", "last": "Last name", "uid": "Username you would like (optional)", "outside": "Your current e-mail address", "send": "Get the link",
        "sent": "Check your mail", "sent.text": "If this address can get an account, a link was sent there. It works for {hours} hours.",
        "closed": "Sign-up is closed", "closed.text": "Ask the person who runs this service for an invitation.",
        "full": "Sign-up is full for today", "full.text": "Come back tomorrow.",
        "gone": "This link no longer works", "gone.text": "It expired or it was used. If you already have an account, use \"Forgot your password\".",
        "failed": "That did not work", "failed.text": "Try again in a moment.",
        "bad name": "Enter your first and last name.", "bad username": "That username is not valid (lowercase letters, digits, dot or dash, 2 to 32 characters).",
        "username taken": "That username is taken.", "bad outside address": "That e-mail address is not valid.", "too many": "Too many requests. Try again later.",
        "mail.subject": "Confirm your address for {brand}",
        "mail.body": "Hello {first},\n\nYou asked for a {brand} account: a mail address and room for your files and photos, on a private server. To create it, confirm your address with the link below; it works for {hours} hours.\n\n{link}\n\nYou get this message because your address was typed at {site}. If that was not you, ignore it: no account will be made."},
 "de": {"title": "Konto erstellen", "intro": "Ein Testkonto mit {gb} GB Speicher für Mail, Dateien und Fotos. Wir senden Ihnen einen Link zur Bestätigung Ihrer Adresse.",
        "first": "Vorname", "last": "Nachname", "uid": "Gewünschter Benutzername (optional)", "outside": "Ihre aktuelle E-Mail-Adresse", "send": "Link erhalten",
        "sent": "Prüfen Sie Ihr Postfach", "sent.text": "Kann diese Adresse ein Konto bekommen, wurde dorthin ein Link gesendet. Er funktioniert {hours} Stunden lang.",
        "closed": "Die Registrierung ist geschlossen", "closed.text": "Bitten Sie die Betreiber dieses Dienstes um eine Einladung.",
        "full": "Heute keine Registrierungen mehr", "full.text": "Kommen Sie morgen wieder.",
        "gone": "Dieser Link funktioniert nicht mehr", "gone.text": "Er ist abgelaufen oder wurde benutzt. Haben Sie schon ein Konto, nutzen Sie \"Passwort vergessen\".",
        "failed": "Das hat nicht geklappt", "failed.text": "Versuchen Sie es gleich noch einmal.",
        "bad name": "Geben Sie Vor- und Nachnamen ein.", "bad username": "Dieser Benutzername ist ungültig (Kleinbuchstaben, Ziffern, Punkt oder Strich, 2 bis 32 Zeichen).",
        "username taken": "Dieser Benutzername ist vergeben.", "bad outside address": "Diese E-Mail-Adresse ist ungültig.", "too many": "Zu viele Anfragen. Versuchen Sie es später.",
        "mail.subject": "Bestätigen Sie Ihre Adresse für {brand}",
        "mail.body": "Hallo {first},\n\nSie haben ein {brand}-Konto angefragt: eine Mailadresse und Platz für Ihre Dateien und Fotos, auf einem privaten Server. Um es zu erstellen, bestätigen Sie Ihre Adresse mit dem Link unten; er gilt {hours} Stunden.\n\n{link}\n\nSie erhalten diese Nachricht, weil Ihre Adresse auf {site} eingegeben wurde. Waren Sie das nicht, ignorieren Sie sie: Es wird kein Konto erstellt."},
}

def words(lang, key, **values):
    code = next((p.strip()[:2].lower() for p in str(lang or "").split(",") if p.strip()[:2].lower() in TEXTS), "en")
    import brand
    return TEXTS[code].get(key, TEXTS["en"].get(key, key)).format(brand=brand.NAME, hours=HOURS, **values)

class Signup:
    """`admin`: the Admin; `check`: valid_person; `webmail`: the public address (for the link)."""
    def __init__(self, admin, check, webmail, group=None, gb=None, per_day=None, now=time.time):
        self.admin, self.check, self.webmail, self.now = admin, check, webmail.rstrip("/"), now
        self.group = (os.environ.get("SIGNUP_GROUP", "") if group is None else group).strip()
        self.gb = float(os.environ.get("SIGNUP_QUOTA_GB", "5") or 5) if gb is None else gb
        self.per_day = int(os.environ.get("SIGNUP_MAX_PER_DAY", "30") or 30) if per_day is None else per_day
        self._asked = {}
        self._lock = threading.Lock()

    @property
    def enabled(self): return bool(self.group)

    def _key(self):
        path = store._path("signup.key")
        try:
            with open(path, "rb") as f: return f.read()
        except OSError:
            os.makedirs(store.DIR, exist_ok=True)
            key = secrets.token_bytes(32)
            with open(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "wb") as f: f.write(key)
            return key

    def _waiting(self):
        try:
            with open(store._path("signup-pending.json")) as f: kept = json.load(f)
        except (OSError, ValueError): return {}
        return {k: p for k, p in kept.items() if p["e"] > self.now()}

    def _keep(self, payload):
        """A code for the link; only its hash is written, beside what was typed."""
        code = secrets.token_urlsafe(18)
        with self._lock:
            kept = self._waiting(); kept[hashlib.sha256(code.encode()).hexdigest()] = payload
            os.makedirs(store.DIR, exist_ok=True)
            path = store._path("signup-pending.json")
            with open(os.open(path + ".new", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f: json.dump(kept, f)
            os.replace(path + ".new", path)
        return code

    def _read(self, token):
        token = str(token)
        if "." not in token: return self._waiting().get(hashlib.sha256(token.encode()).hexdigest())
        body, _, mac = token.partition(".")            # a link sent before the short codes
        if not body or not hmac.compare_digest(mac, hmac.new(self._key(), body.encode(), hashlib.sha256).hexdigest()[:40]): return None
        try: p = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
        except ValueError: return None
        return p if isinstance(p, dict) and float(p.get("e", 0)) > self.now() else None

    def _today(self): return time.strftime("%Y-%m-%d", time.gmtime(self.now()))

    def made_today(self):
        return sum(1 for p in self.admin.ldap.people() if store.meta(p["uid"]).get("signup") == self._today())

    def request(self, f, ip, lang=None):
        """Mail the confirmation link. Raises Error for what the person can fix (the form says so);
        says nothing about an address that already has an account."""
        if not self.enabled: raise Error("closed", 404)
        if str(f.get("website", "")).strip(): return                        # a robot filled the hidden field
        now = self.now(); outside = str(f.get("outside", "")).strip().lower()
        for k in ("ip:" + ip, "to:" + outside):
            self._asked[k] = [t for t in self._asked.get(k, []) if now - t < 3600]
        if len(self._asked["ip:" + ip]) >= 5 or len(self._asked["to:" + outside]) >= 3: raise Error("too many", 429)
        self._asked["ip:" + ip].append(now); self._asked["to:" + outside].append(now)
        everyone = self.admin.ldap.people()
        uid, clean = self.check(f, {p["uid"] for p in everyone})
        from admin_groups import taken_addresses
        if f"{uid}@{self.admin.domain}" in taken_addresses(everyone, self.admin.ldap.groups()): raise Error("username taken", 409)
        if any((p.get("outside") or "").lower() == clean["outside"] for p in everyone): return      # already has an account: no mail, same answer
        if self.made_today() >= self.per_day: raise Error("full", 503)
        first, last = str(f.get("first", "")).strip(), str(f.get("last", "")).strip()
        token = self._keep({"f": first, "l": last, "u": uid, "o": clean["outside"], "g": str(lang or "")[:20], "e": now + HOURS * 3600})
        link = f"{self.webmail}/inscription/confirm/{token}"
        self.admin.mailer(clean["outside"], words(lang, "mail.subject"), words(lang, "mail.body", first=first, link=link, site=f"{self.webmail}/inscription"), lang=lang)
        store.journal_add("signup", "signup", uid, "asked for an account (link sent to the outside address)")

    def confirm(self, token):
        """Make the account; the link to choose a password. Raises Error: gone (410), full (503)."""
        if not self.enabled: raise Error("closed", 404)
        p = self._read(token)
        if not p: raise Error("gone", 410)
        if any(x["uid"] == p["u"] for x in self.admin.ldap.people()): raise Error("gone", 410)     # used already
        if self.made_today() >= self.per_day: raise Error("full", 503)
        res = self.admin.invite("signup", {"first": p["f"], "last": p["l"], "uid": p["u"], "outside": p["o"], "groups": ["mail", "files", self.group],
                                            "total": self.gb, "lang": p.get("g")}, deliver=False)
        store.set_meta(p["u"], signup=self._today())
        if not res.get("link"): raise Error("failed", 502)
        return res["link"]
