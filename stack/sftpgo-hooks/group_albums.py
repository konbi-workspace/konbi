"""Group albums in Photos (bulwark-immich SPEC F15), and Photos access (#12).

For each team group in LLDAP (not mail, files, lldap_*), an Immich album named after the
group, owned by a service account, shared as editor with the group's members who can use
Photos (members of `files`). Members who leave the group lose access; their photos stay
in the album. An album whose group is gone is kept (nothing is deleted). Every
GROUP_ALBUM_SECONDS (default 300).

The service account (IMMICH_SERVICE_EMAIL) gets a key with album rights only, made with
the same one-time-password sign-in as people's keys (immich_connect.as_user).
"""
import os, re, secrets, time
from ldap3 import Server, Connection, SUBTREE

import brand, hooks
from immich_connect import immich, find_user, as_user, ADMIN_KEY

SERVICE_EMAIL = os.environ.get("IMMICH_SERVICE_EMAIL", "group-albums@group-albums.local")
SERVICE_NAME = f"{brand.NAME} group albums"
KEY_NAME = f"{brand.NAME} group albums"
SECONDS = int(os.environ.get("GROUP_ALBUM_SECONDS", "300"))
MARK = f"({brand.NAME} group album)"                 # in a new album's description
MARKED = re.compile(r"\([^()]*group album\)")             # any brand's: a renamed install keeps its albums
_key = None

def members_by_group():
    """{group: [(uid, mail, name)]} for people in `files` (they can use Photos)."""
    out = {}
    files_dn = f"cn={hooks.FILES_GROUP},ou=groups,{hooks.BASE_DN}".lower()
    with Connection(Server(hooks.LDAP_URL), hooks.BIND_DN, hooks.BIND_PW, auto_bind=True) as c:
        c.search(f"ou=people,{hooks.BASE_DN}", "(objectClass=person)", SUBTREE, attributes=["uid", "mail", "memberOf", "cn"])
        for e in c.entries:
            dns = [str(d) for d in (e.memberOf.values if "memberOf" in e else [])]
            if files_dn not in [d.lower() for d in dns] or "mail" not in e or not str(e.mail): continue
            for g in hooks.team_groups(dns):
                out.setdefault(g, []).append((str(e.uid), str(e.mail), str(e.cn) if "cn" in e else str(e.uid)))
    return out

def ensure_user(email, name, label=None):
    u = find_user(email)
    if u: return u
    body = {"email": email, "name": name, "password": secrets.token_urlsafe(32), "shouldChangePassword": False}
    if label: body["storageLabel"] = label
    status, u = immich("POST", "/admin/users", body, key=ADMIN_KEY)
    if status not in (200, 201): raise RuntimeError(f"create {email}: {status}")
    return u

def service_key():
    global _key
    if _key:
        status, _ = immich("GET", "/albums", key=_key)
        if status == 200: return _key
    svc = ensure_user(SERVICE_EMAIL, SERVICE_NAME)
    def make(token):
        status, keys = immich("GET", "/api-keys", token=token)
        for k in keys or []:
            if k.get("name") == KEY_NAME: immich("DELETE", f"/api-keys/{k['id']}", token=token)
        status, made = immich("POST", "/api-keys", {"name": KEY_NAME, "permissions": [
            "album.create", "album.read", "album.update", "albumUser.create", "albumUser.update", "albumUser.delete", "user.read"]}, token=token)
        if status not in (200, 201): raise RuntimeError(f"service key: {status}")
        return made["secret"]
    _key = as_user(svc["id"], SERVICE_EMAIL, make)
    return _key

def albums(key=None):
    """{group: its album}."""
    status, found = immich("GET", "/albums", key=key or service_key())
    if status != 200: raise RuntimeError(f"albums: {status}")
    return {a["albumName"]: a for a in found if MARKED.search(a.get("description") or "")}

def sync_once():
    groups = members_by_group()
    if not groups: return
    key = service_key()
    mine = albums(key)
    for g, people in sorted(groups.items()):
        want = {}
        for uid, mail, name in people:
            want[ensure_user(mail, name, uid)["id"]] = uid
        album = mine.get(g)
        if not album:
            status, album = immich("POST", "/albums", {"albumName": g, "description": f"Shared with everyone in {g} {MARK}",
                                                       "albumUsers": [{"userId": i, "role": "editor"} for i in want]}, key=key)
            print(f"group album {g}: created for {sorted(want.values())} ({status})", flush=True)
            continue
        have = {u["user"]["id"] for u in album.get("albumUsers") or [] if u.get("role") != "owner"}
        add = [i for i in want if i not in have]
        if add:
            status, _ = immich("PUT", f"/albums/{album['id']}/users", {"albumUsers": [{"userId": i, "role": "editor"} for i in add]}, key=key)
            print(f"group album {g}: added {[want[i] for i in add]} ({status})", flush=True)
        for i in have - set(want):
            status, _ = immich("DELETE", f"/albums/{album['id']}/user/{i}", key=key)
            print(f"group album {g}: removed a member who left ({status})", flush=True)

def files_members():
    """{uid} of people in `files` (who may use Photos)."""
    with Connection(Server(hooks.LDAP_URL), hooks.BIND_DN, hooks.BIND_PW, auto_bind=True) as c:
        c.search(f"cn={hooks.FILES_GROUP},ou=groups,{hooks.BASE_DN}", "(objectClass=*)", SUBTREE, attributes=["member", "uniqueMember"])
        out = set()
        for e in c.entries:
            for attr in ("member", "uniqueMember"):
                if attr in e:
                    for dn in e[attr].values:
                        out.add(str(dn).split(",")[0].split("=", 1)[1])
        return out

def disable(u):
    """Someone left `files` (bulwark-immich #12: disable, never delete): their keys and
    sessions go, their password becomes random, uploads stop (quota 0). Authelia's
    files-only policy already stops konbi sign-in. Their photos stay."""
    def act(token):
        status, keys = immich("GET", "/api-keys", token=token)
        for k in keys or []: immich("DELETE", f"/api-keys/{k['id']}", token=token)
        immich("DELETE", "/sessions", token=token)   # every other session
    as_user(u["id"], u["email"], act)                # leaves a random password
    immich("PUT", f"/admin/users/{u['id']}", {"quotaSizeInBytes": 0}, key=ADMIN_KEY)

def sync_access():
    """Disable Photos accounts of people who left `files`; enable them again when they
    come back (no quota: bulwark-immich #11)."""
    allowed = files_members()
    if not allowed: return                           # LDAP hiccup: change nothing
    status, users = immich("GET", "/admin/users", key=ADMIN_KEY)
    for u in users or []:
        label = u.get("storageLabel")
        if not label or u.get("isAdmin") or u.get("email") == SERVICE_EMAIL or u.get("deletedAt"): continue
        if label not in allowed and u.get("quotaSizeInBytes") != 0:
            disable(u); print(f"photos access {label}: disabled (left {hooks.FILES_GROUP})", flush=True)
        elif label in allowed and u.get("quotaSizeInBytes") == 0:
            immich("PUT", f"/admin/users/{u['id']}", {"quotaSizeInBytes": None}, key=ADMIN_KEY)
            print(f"photos access {label}: enabled again", flush=True)

def loop():
    time.sleep(20)
    while True:
        try: sync_once()
        except Exception as e: print(f"group albums: {e}", flush=True)
        try: sync_access()
        except Exception as e: print(f"photos access: {e}", flush=True)
        time.sleep(SECONDS)
