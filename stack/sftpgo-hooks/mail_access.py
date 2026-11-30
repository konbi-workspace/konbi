"""What the services that label mail share (mail_sorter.py, mail_linker.py): the list of
mailboxes, an IMAP sign-in to any of them, a message's text, and each person's on/off switch.
The sign-in is "<address>%sorter": the mail-sorter account may act for users (Stalwart
permission "impersonate"), so nobody's password is stored."""
import datetime as dt, imaplib, json, os, re, ssl, threading
from ldap3 import Connection, Server, SUBTREE
import hooks

HOST = os.environ.get("SORTER_IMAP_HOST", "stalwart")
USER = os.environ.get("MAIL_SORTER_USER", "sorter")
PASSWORD = os.environ.get("MAIL_SORTER_PASSWORD", "")
SKIP = {"tasks-mail", "mail-sorter", "webmail-signin"}

def mail_users():
    c = Connection(Server(hooks.LDAP_URL), hooks.BIND_DN, hooks.BIND_PW, auto_bind=True)
    c.search(hooks.BASE_DN, f"(&(objectClass=person)(memberOf=cn=mail,ou=groups,{hooks.BASE_DN}))", SUBTREE, attributes=["uid"])
    return sorted({str(e.uid) for e in c.entries} - SKIP)

def sign_in(uid, lookup=None):
    """The name to act for uid with. Stalwart reads what stands before % as an address (a bare
    name means that name at the mail domain), which after an address change is not uid's
    mailbox and may be someone else's: so it is uid's own address, from LLDAP."""
    info = (lookup or hooks.lookup)(uid)
    mail = info[1].strip().lower() if info else ""
    if "@" not in mail or "%" in mail: raise LookupError(f"no address for {uid}")
    return f"{mail}%{USER}"

def connect(uid):
    ctx = ssl.create_default_context(); ctx.check_hostname = False; ctx.verify_mode = ssl.CERT_NONE   # internal network
    m = imaplib.IMAP4_SSL(HOST, 993, ssl_context=ctx, timeout=60)
    m.login(sign_in(uid), PASSWORD)
    return m

def close(m):
    try: m.logout()
    except Exception: pass

def text(msg, limit=4000):
    """The start of a parsed message's text (HTML without its tags)."""
    part = msg.get_body(preferencelist=("plain", "html"))
    if not part: return ""
    try: body = part.get_content()
    except Exception: return ""
    if part.get_content_type() == "text/html": body = re.sub(r"<[^>]+>", " ", body)
    return body[:limit]

class Switch:
    """A per-person on/off kept in the state volume: on until turned off. since(uid) is the
    first day whose mail is looked at: the day before first use, or the day turned back on."""
    def __init__(self, name):
        self.path = os.path.join(os.environ.get("STATE_DIR", "/state"), name)
        self.lock = threading.Lock()

    def _load(self):
        try:
            with open(self.path) as f: return json.load(f)
        except (OSError, ValueError): return {}

    def _save(self, data):
        with open(self.path + ".tmp", "w") as f: json.dump(data, f)
        os.replace(self.path + ".tmp", self.path)

    def enabled(self, uid):
        return not self._load().get(uid, {}).get("off")

    def set(self, uid, on):
        with self.lock:
            data = self._load(); entry = data.setdefault(uid, {})
            entry["off"] = not on
            if on: entry["since"] = dt.date.today().isoformat()     # only mail from now on
            self._save(data)

    def since(self, uid):
        with self.lock:
            data = self._load(); entry = data.setdefault(uid, {})
            if "since" not in entry:
                entry["since"] = (dt.date.today() - dt.timedelta(days=1)).isoformat(); self._save(data)
            return dt.date.fromisoformat(entry["since"])
