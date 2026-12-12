"""LLDAP for the Admin service: its GraphQL API (as the LLDAP administrator) and the
LDAP password change. Nothing else in the stack holds this administrator's password."""
import json, os, re, urllib.request
import notes
from ldap3 import Server, Connection

URL = os.environ.get("LLDAP_URL", "http://lldap:17170")
LDAP_URL = os.environ.get("LDAP_URL", "ldap://lldap:3890")
BASE_DN = os.environ.get("LDAP_BASE_DN", "")
ALIAS_SLOTS = [f"mailAlias{i}" for i in range(1, 6)]
INVITE_ATTR = "inviteEmail"
USER_Q = "id email displayName creationDate attributes { name value } groups { id displayName }"

class Error(Exception):
    def __init__(self, code, status=400): super().__init__(code); self.code = code; self.status = status

class Lldap:
    def __init__(self, password=None):
        self.password = password if password is not None else os.environ.get("LLDAP_ADMIN_PASSWORD", "")
        self.token = None

    def _post(self, path, body, token=None):
        h = {"Content-Type": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})}
        req = urllib.request.Request(URL + path, data=json.dumps(body).encode(), headers=h)
        with urllib.request.urlopen(req, timeout=20) as r: return json.load(r)

    def gql(self, query, **variables):
        for attempt in (0, 1):
            if not self.token:
                self.token = self._post("/auth/simple/login", {"username": "admin", "password": self.password})["token"]
            try: r = self._post("/api/graphql", {"query": query, "variables": variables}, self.token)
            except urllib.error.HTTPError as e:
                if e.code == 401 and not attempt: self.token = None; continue
                raise
            if r.get("errors"): raise Error("lldap: " + json.dumps(r["errors"])[:200], 502)
            return r["data"]

    # reading
    def people(self):
        return [shape(u) for u in self.gql("{ users { %s } }" % USER_Q)["users"]]

    def person(self, uid):
        try: return shape(self.gql("query($i: String!) { user(userId: $i) { %s } }" % USER_Q, i=uid)["user"])
        except Error as e:
            if "not found" not in str(e).lower(): notes.note(("person", uid), f"lldap: looking up {uid} failed ({e})")
            return None

    def groups(self):
        return [{"id": g["id"], "name": g["displayName"], "members": [u["id"] for u in g["users"]], "mail": attr(g, "mail"),
                 "aliases": [v for s in ALIAS_SLOTS if (v := attr(g, s))]}
                for g in self.gql("{ groups { id displayName attributes { name value } users { id } } }")["groups"]]

    # pictures: LLDAP's own `avatar` attribute, a JPEG in base64
    def avatars(self):
        """{uid: base64} of those who have a picture."""
        return {u["id"]: v for u in self.gql("{ users { id attributes { name value } } }")["users"] if (v := attr(u, "avatar"))}

    def set_avatar(self, uid, value):
        u = {"id": uid, **({"insertAttributes": [{"name": "avatar", "value": [value]}]} if value else {"removeAttributes": ["avatar"]})}
        self.gql("mutation($u: UpdateUserInput!) { updateUser(user: $u) { ok } }", u=u)

    def ensure_schema(self):
        have = {a["name"].lower() for a in self.gql("{ schema { userSchema { attributes { name } } } }")["schema"]["userSchema"]["attributes"]}
        if INVITE_ATTR.lower() not in have:
            self.gql("mutation($n: String!) { addUserAttribute(name: $n, attributeType: STRING, isList: false, isVisible: true, isEditable: false) { ok } }", n=INVITE_ATTR)

    # writing
    def create(self, uid, email, name, outside, aliases):
        self.gql("mutation($u: CreateUserInput!) { createUser(user: $u) { id } }", u={"id": uid, "email": email, "displayName": name})
        self.update(uid, outside=outside, aliases=aliases)

    def update(self, uid, name=None, outside=None, aliases=None):
        u = {"id": uid}
        if name is not None: u["displayName"] = name
        ins = []
        if outside is not None: ins.append({"name": INVITE_ATTR, "value": [outside]})
        if aliases is not None:
            had = len((self.person(uid) or {}).get("aliases", []))
            ins += [{"name": ALIAS_SLOTS[i], "value": [aliases[i]]} for i in range(len(aliases))]
            drop = [ALIAS_SLOTS[i] for i in range(len(aliases), max(had, len(aliases)))]
            if drop: u["removeAttributes"] = drop
        if ins: u["insertAttributes"] = ins
        self.gql("mutation($u: UpdateUserInput!) { updateUser(user: $u) { ok } }", u=u)

    def delete(self, uid): self.gql("mutation($i: String!) { deleteUser(userId: $i) { ok } }", i=uid)
    def add_to(self, uid, gid): self.gql("mutation($u: String!, $g: Int!) { addUserToGroup(userId: $u, groupId: $g) { ok } }", u=uid, g=gid)
    def remove_from(self, uid, gid): self.gql("mutation($u: String!, $g: Int!) { removeUserFromGroup(userId: $u, groupId: $g) { ok } }", u=uid, g=gid)
    def create_group(self, name): return self.gql("mutation($n: String!) { createGroup(name: $n) { id } }", n=name)["createGroup"]["id"]

    def rename_group(self, gid, name): self.gql("mutation($g: UpdateGroupInput!) { updateGroup(group: $g) { ok } }", g={"id": gid, "displayName": name})
    def delete_group(self, gid): self.gql("mutation($i: Int!) { deleteGroup(groupId: $i) { ok } }", i=gid)

    def set_group_addresses(self, gid, mail, aliases, had):
        """The group's address and its other addresses (`had`: how many it had)."""
        g, ins, drop = {"id": gid}, [], []
        if mail: ins.append({"name": "mail", "value": [mail]})
        else: drop.append("mail")
        ins += [{"name": ALIAS_SLOTS[i], "value": [a]} for i, a in enumerate(aliases)]
        drop += ALIAS_SLOTS[len(aliases):max(had, len(aliases))]
        if ins: g["insertAttributes"] = ins
        if drop: g["removeAttributes"] = drop
        self.gql("mutation($g: UpdateGroupInput!) { updateGroup(group: $g) { ok } }", g=g)

    def check_password(self, uid, password):
        """Is this the person's password now? (An LDAP bind as them.)"""
        if not password: return False
        c = Connection(Server(LDAP_URL), f"uid={uid},ou=people,{BASE_DN}", password)
        try: return bool(c.bind())
        finally: c.unbind()

    def set_password(self, uid, password):
        """LDAP password change as the LLDAP administrator (no old password needed)."""
        c = Connection(Server(LDAP_URL), f"uid=admin,ou=people,{BASE_DN}", self.password, auto_bind=True)
        try:
            if not c.extend.standard.modify_password(f"uid={uid},ou=people,{BASE_DN}", None, password): raise Error("password not set", 502)
        finally: c.unbind()

def attr(obj, name):
    for a in obj.get("attributes") or []:
        if a["name"].lower() == name.lower() and a["value"]: return a["value"][0] if isinstance(a["value"], list) else a["value"]
    return ""

def shape(u):
    return {"uid": u["id"], "mail": u["email"], "name": u["displayName"] or u["id"], "created": (u.get("creationDate") or "")[:10],
            "outside": attr(u, INVITE_ATTR), "aliases": [v for s in ALIAS_SLOTS if (v := attr(u, s))],
            "groups": sorted(g["displayName"] for g in u["groups"])}
