"""Who may take appointments: the people with a mail account, read from LLDAP."""
import os, re
from dataclasses import dataclass
from ldap3 import Server, Connection, SUBTREE
from ldap3.utils.conv import escape_filter_chars

LDAP_URL = os.environ.get("LDAP_URL", "ldap://lldap:3890")
BASE_DN = os.environ.get("LDAP_BASE_DN", "")
BIND_DN = os.environ.get("LDAP_BIND_DN", "")
BIND_PW = os.environ.get("LDAP_BIND_PASSWORD", "")
GROUP = os.environ.get("BOOKING_GROUP", "mail")
USERNAME_RE = re.compile(r"^[a-z0-9._-]{2,64}$")

@dataclass(frozen=True)
class Person:
    uid: str
    mail: str
    name: str

def person(attributes):
    """A Person from an entry's attributes ({name: [values]}), or None without the group or an address."""
    one = lambda key: str((attributes.get(key) or [""])[0])
    groups = {str(g).split(",", 1)[0].split("=", 1)[-1].lower() for g in attributes.get("memberOf") or []}
    uid, mail = one("uid").lower(), one("mail")
    if not (mail and GROUP.lower() in groups and USERNAME_RE.match(uid)): return None
    return Person(uid, mail, one("cn") or uid)

def _search(query):
    with Connection(Server(LDAP_URL, connect_timeout=10), BIND_DN, BIND_PW, auto_bind=True, receive_timeout=20) as c:
        c.search(f"ou=people,{BASE_DN}", query, SUBTREE, attributes=["uid", "mail", "cn", "memberOf"])
        return [{name: e[name].values for name in e.entry_attributes} for e in c.entries]

def lookup(uid):
    if not USERNAME_RE.match(uid or ""): return None
    found = _search(f"(uid={escape_filter_chars(uid)})")
    return person(found[0]) if found else None

def signed_in(username):
    """Whom the webmail says is signed in: a directory username, or a person's own address."""
    name = str(username or "").strip().lower()
    if "@" not in name: return lookup(name)
    found = [e for e in _search(f"(mail={escape_filter_chars(name)})") if str((e.get("mail") or [""])[0]).lower() == name]
    return person(found[0]) if len(found) == 1 else None
