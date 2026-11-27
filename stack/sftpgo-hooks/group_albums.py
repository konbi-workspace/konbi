"""Group albums in Photos (bulwark-immich SPEC F15).

For each team group in LLDAP (not mail, files, lldap_*), an Immich album named after the
group, owned by a service account, shared as editor with the group's members who can use
Photos (members of `files`). Members who leave the group lose access; their photos stay
in the album. An album whose group is gone is kept (nothing is deleted). Every
GROUP_ALBUM_SECONDS (default 300).

The service account (IMMICH_SERVICE_EMAIL) gets a key with album rights only, made with
the same one-time-password sign-in as people's keys (immich_connect.as_user).
"""
import os, secrets, time
from ldap3 import Server, Connection, SUBTREE

import hooks
from immich_connect import immich, find_user, as_user, ADMIN_KEY

SERVICE_EMAIL = os.environ.get("IMMICH_SERVICE_EMAIL", "group-albums@konbi.local")
SERVICE_NAME = "konbi group albums"
KEY_NAME = "konbi group albums"
SECONDS = int(os.environ.get("GROUP_ALBUM_SECONDS", "300"))
MARK = "(konbi group album)"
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

def sync_once():
    groups = members_by_group()
    if not groups: return
    key = service_key()
    status, albums = immich("GET", "/albums", key=key)
    if status != 200: raise RuntimeError(f"albums: {status}")
    mine = {a["albumName"]: a for a in albums if MARK in (a.get("description") or "")}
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
        have = {u["user"]["id"] for u in album.get("albumUsers") or []}
        add = [i for i in want if i not in have]
        if add:
            status, _ = immich("PUT", f"/albums/{album['id']}/users", {"albumUsers": [{"userId": i, "role": "editor"} for i in add]}, key=key)
            print(f"group album {g}: added {[want[i] for i in add]} ({status})", flush=True)
        for i in have - set(want):
            status, _ = immich("DELETE", f"/albums/{album['id']}/user/{i}", key=key)
            print(f"group album {g}: removed a member who left ({status})", flush=True)

def loop():
    time.sleep(20)
    while True:
        try: sync_once()
        except Exception as e: print(f"group albums: {e}", flush=True)
        time.sleep(SECONDS)
