"""The people and the projects, read from LLDAP: the only place they are managed."""
import os, re
from dataclasses import dataclass
from ldap3 import Server, Connection, SUBTREE
from ldap3.utils.conv import escape_filter_chars

LDAP_URL = os.environ.get("LDAP_URL", "ldap://lldap:3890")
BASE_DN = os.environ.get("LDAP_BASE_DN", "")
BIND_DN = os.environ.get("LDAP_BIND_DN", "")
BIND_PW = os.environ.get("LDAP_BIND_PASSWORD", "")
GROUP = os.environ.get("CHAT_GROUP", "konbi")          # its members have Chat
ADMIN_GROUP = "lldap_admin"                            # and these are Chatto's admins
ATTRIBUTES = ["uid", "mail", "cn", "memberOf", "entryUUID"]
USERNAME_RE = re.compile(r"^[a-z0-9._-]{2,64}$")

@dataclass(frozen=True)
class Person:
    uid: str
    mail: str
    name: str
    who: str                 # LLDAP's identifier of this entry: another one if the username is given again
    member: bool             # has Chat
    admin: bool = False

@dataclass(frozen=True)
class Project:
    who: str                 # LLDAP's identifier of the group: another one for a new group of an old name
    name: str
    ref: str                 # "" without a reference
    archived: bool
    members: frozenset       # usernames

def uid_of(username):
    """The directory username in "alice" or "alice@domain", or ""."""
    u = str(username or "").strip().lower().split("@", 1)[0]
    return u if USERNAME_RE.match(u) else ""

def person(attributes):
    """A Person from an entry's attributes ({name: [values]})."""
    one = lambda key: str((attributes.get(key) or [""])[0])
    groups = {str(g).split(",", 1)[0].split("=", 1)[-1].lower() for g in attributes.get("memberOf") or []}
    uid, mail = one("uid").lower(), one("mail")
    return Person(uid, mail, one("cn") or uid, one("entryUUID"),
                  bool(mail) and GROUP.lower() in groups, ADMIN_GROUP in groups)

def _search(query):
    with Connection(Server(LDAP_URL, connect_timeout=10), BIND_DN, BIND_PW, auto_bind=True, receive_timeout=20) as c:
        c.search(f"ou=people,{BASE_DN}", query, SUBTREE, attributes=ATTRIBUTES)
        return [person({name: e[name].values for name in e.entry_attributes}) for e in c.entries]

def project(attributes):
    """A Project from a group entry's attributes ({name: [values]}), names in any case."""
    got = {name.lower(): values for name, values in attributes.items()}
    one = lambda key: str((got.get(key) or [""])[0])
    ref = one("konbiproject")
    people = (str(dn).split(",", 1)[0].split("=", 1)[-1].lower() for dn in got.get("uniquemember") or [])
    return Project(one("entryuuid"), one("cn"), "" if ref == "-" else ref, one("projectstatus") == "archived", frozenset(people))

def projects():
    """{who: Project} for every project (bulwark-projects: a group marked `konbiproject`)."""
    with Connection(Server(LDAP_URL, connect_timeout=10), BIND_DN, BIND_PW, auto_bind=True, receive_timeout=20) as c:
        c.search(f"ou=groups,{BASE_DN}", "(konbiproject=*)", SUBTREE,
                 attributes=["cn", "konbiproject", "projectstatus", "entryUUID", "uniqueMember"])
        found = [project({name: e[name].values for name in e.entry_attributes}) for e in c.entries]
    return {p.who: p for p in found if p.who and p.name}

def lookup(uid):
    found = _search(f"(uid={escape_filter_chars(uid)})")
    return found[0] if found else None

def members():
    """{uid: Person} for everyone with Chat."""
    return {p.uid: p for p in _search("(objectClass=person)") if p.member and USERNAME_RE.match(p.uid)}
