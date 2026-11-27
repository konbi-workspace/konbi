"""Projects (bulwark-projects SPEC, wiki decision 54). A project is an LLDAP group with the
attribute "konbiproject" (its reference, or "-"), "projectstatus" (active | archived),
"tasksproject" (the Vikunja project id), "projectslug" (kept through renames: it is in the
URL and the mail tag) and "projectcontacts" (JSON). The group already gives its members a shared Drive
folder and a Photos album; this module adds a Tasks project shared with the members, and
the routes the Projects plugin uses (served by caldav_tokens.py, port 8004):
  GET  /projects                          my projects
  POST /projects {name, ref, members}     create (creator included)
  GET  /projects/folders                  my shared folders that aren't projects yet
  POST /projects/adopt {name, ref}        make one of them a project
  GET  /projects/<slug>                   one project + overview (files, tasks, album)
  PUT  /projects/<slug>/members {members} the team (only members may change it)
  PUT  /projects/<slug>/contacts {contacts} outside people: [{name, email, role}]
  PUT  /projects/<slug>/settings {name, ref} rename; folder, album and Tasks project follow
  PUT  /projects/<slug>/status {status}   active | archived
  GET  /people                            who can be added: [{uid, name, mail}]
  GET, PUT /linking {on}                  add my new emails to projects (mail_linker.py)
Only members see a project. This module reads no mail (mail_linker.py labels it)."""
import json, os, re, threading, time, unicodedata, urllib.parse, urllib.request
import hooks

LLDAP = os.environ.get("LLDAP_HTTP_URL", "http://lldap:17170")
USER = os.environ.get("LLDAP_PROJECTS_USER", "konbi-projects")
PASSWORD = os.environ.get("LLDAP_PROJECTS_PASSWORD", "")
NAME_RE = hooks.GROUP_RE   # accents allowed: "Rénovation Café Lumière"
_lock = threading.Lock()
_tok = {"t": None, "at": 0}

class Error(Exception):
    def __init__(self, status, code): super().__init__(code); self.status, self.code = status, code

def slug(name):
    """URL and tag id: "Rénovation Café Lumière" -> "renovation-cafe-lumiere"."""
    plain = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    return re.sub(r"-{2,}", "-", re.sub(r"[^a-z0-9-]", "", re.sub(r"[\s_.'&()]+", "-", plain.strip().lower()))).strip("-")[:60] or "project"

# ── LLDAP ───────────────────────────────────────────────────────────
def _http(path, body, token=None):
    h = {"Content-Type": "application/json"}
    if token: h["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(LLDAP + path, data=json.dumps(body).encode(), headers=h)
    with urllib.request.urlopen(req, timeout=15) as r: return json.load(r)

def gql(query, **variables):
    if not _tok["t"] or time.time() - _tok["at"] > 600:
        _tok["t"] = _http("/auth/simple/login", {"username": USER, "password": PASSWORD})["token"]; _tok["at"] = time.time()
    r = _http("/api/graphql", {"query": query, "variables": variables}, _tok["t"])
    if r.get("errors"): raise RuntimeError(json.dumps(r["errors"])[:300])
    return r["data"]

def _attr(g, name):
    for a in g.get("attributes") or []:
        if a["name"].lower() == name: return (a.get("value") or [None])[0]
    return None

def all_projects():
    """Every project group: [{id, name, slug, ref, status, tasks, members: [uid]}]."""
    data = gql("{ groups { id displayName attributes { name value } users { id displayName } } }")
    out = []
    for g in data["groups"]:
        ref = _attr(g, "konbiproject")
        if ref is None: continue
        try: contacts = json.loads(_attr(g, "projectcontacts") or "[]")
        except ValueError: contacts = []
        out.append({"id": g["id"], "name": g["displayName"], "slug": _attr(g, "projectslug") or slug(g["displayName"]), "ref": "" if ref == "-" else ref,
                    "contacts": contacts,
                    "status": _attr(g, "projectstatus") or "active", "tasks": int(_attr(g, "tasksproject") or 0) or None,
                    "members": sorted(u["id"] for u in g["users"]), "names": {u["id"]: u["displayName"] or u["id"] for u in g["users"]}})
    return out

def mine(uid):
    return [p for p in all_projects() if uid in p["members"]]

def find(uid, s):
    p = next((p for p in all_projects() if p["slug"] == s), None)
    if not p: raise Error(404, "not found")
    if uid not in p["members"]: raise Error(403, "not a member")
    return p

def _set_attrs(gid, **attrs):
    gql("mutation($g: UpdateGroupInput!) { updateGroup(group: $g) { ok } }",
        g={"id": gid, "insertAttributes": [{"name": k, "value": [str(v)]} for k, v in attrs.items()]})

def people():
    import vikunja_connect as vc
    return [{"uid": u, "mail": m, "name": n} for u, (m, n) in sorted(vc.people().items(), key=lambda x: x[1][1].lower())]

def _known(members):
    ok = {p["uid"] for p in people()}
    bad = [m for m in members if m not in ok]
    if bad: raise Error(400, "unknown people")
    return members

def set_members(p, members):
    want, have = set(members), set(p["members"])
    if not want: raise Error(400, "a project needs someone")
    for u in want - have: gql("mutation($u: String!, $g: Int!) { addUserToGroup(userId: $u, groupId: $g) { ok } }", u=u, g=p["id"])
    for u in have - want: gql("mutation($u: String!, $g: Int!) { removeUserFromGroup(userId: $u, groupId: $g) { ok } }", u=u, g=p["id"])
    p["members"] = sorted(want)
    sync_tasks(p)
    return p

def clean_name(name):
    """A project (so group and folder) name as stored, or Error."""
    name = unicodedata.normalize("NFC", re.sub(r"\s+", " ", str(name or "")).strip())
    if not NAME_RE.match(name): raise Error(400, "bad name")
    low = name.lower()
    if low in hooks.SYSTEM_GROUPS or low.startswith("lldap_") or low == "konbi": raise Error(400, "name taken")
    return name

def clean_ref(ref):
    return re.sub(r"\s+", " ", str(ref or "")).strip()[:40]

def create(uid, name, ref, members):
    name, ref = clean_name(name), clean_ref(ref)
    with _lock:
        existing = {g["displayName"].lower() for g in gql("{ groups { displayName } }")["groups"]}
        if name.lower() in existing or any(p["slug"] == slug(name) for p in all_projects()): raise Error(409, "name taken")
        members = _known(sorted(set([uid] + [str(m) for m in members or []])))
        gid = gql("mutation($n: String!) { createGroup(name: $n) { id } }", n=name)["createGroup"]["id"]
        _set_attrs(gid, konbiproject=ref or "-", projectstatus="active", projectslug=slug(name))
        p = {"id": gid, "name": name, "slug": slug(name), "ref": ref, "status": "active", "tasks": None, "members": [], "names": {}, "contacts": []}
        set_members(p, members)
    return find(uid, p["slug"])

def team_groups_of(uid):
    """Shared folders (team groups) of uid that aren't projects yet: they can become one."""
    info = hooks.lookup(uid)
    taken = {p["name"] for p in all_projects()}
    return [g for g in (info[3] if info else []) if g not in taken and g.lower() != "konbi"]

def adopt(uid, name, ref):
    """Make an existing team group (its folder and album already exist) a project."""
    if name not in team_groups_of(uid): raise Error(404, "not found")
    g = next(g for g in gql("{ groups { id displayName } }")["groups"] if g["displayName"] == name)
    with _lock:
        if any(p["slug"] == slug(name) for p in all_projects()): raise Error(409, "name taken")
        _set_attrs(g["id"], konbiproject=clean_ref(ref) or "-", projectstatus="active", projectslug=slug(name))
    p = find(uid, slug(name)); sync_tasks(p)
    return p

def rename(p, name, ref=None):
    """New name (and reference): the group, the Drive folder (same files), the album and the
    Tasks project follow. The slug, and so the mail tag, stays."""
    old = p["name"]
    if name != old:
        name = clean_name(name)
        with _lock:
            others = {g["displayName"].lower() for g in gql("{ groups { id displayName } }")["groups"] if g["id"] != p["id"]}
            if name.lower() in others: raise Error(409, "name taken")
            _move_folder(old, name)
            gql("mutation($g: UpdateGroupInput!) { updateGroup(group: $g) { ok } }", g={"id": p["id"], "displayName": name})
            _rename_album(old, name)
        p["name"] = name
    if ref is not None:
        p["ref"] = clean_ref(ref); _set_attrs(p["id"], konbiproject=p["ref"] or "-")
    _set_attrs(p["id"], projectslug=p["slug"])
    sync_tasks(p)
    return p

def _move_folder(old, new):
    """SFTPGo: a folder object with the new name on the old directory, so no file moves."""
    import connect
    s, f = connect.sftpgo("GET", "/api/v2/folders/" + urllib.parse.quote(f"group-{old}"))
    if s == 404: return                                      # no folder yet: made under the new name
    if s != 200: raise Error(502, "upstream")
    # A folder left under the new name holds someone else's files: don't take it over.
    if connect.sftpgo("GET", "/api/v2/folders/" + urllib.parse.quote(f"group-{new}"))[0] != 404: raise Error(409, "name taken")
    s, _ = connect.sftpgo("POST", "/api/v2/folders", {"name": f"group-{new}", "mapped_path": f["mapped_path"], "description": f"Shared folder of the LLDAP group {new}"})
    if s not in (200, 201): raise Error(502, "upstream")
    hooks._known_folders.add(f"group-{new}")
    s, users = connect.sftpgo("GET", "/api/v2/users?limit=500")
    for u in users or []:
        vf = u.get("virtual_folders") or []
        if not any(x["name"] == f"group-{old}" for x in vf): continue
        vf = [x for x in vf if x["name"] != f"group-{old}"] + [{"name": f"group-{new}", "virtual_path": f"/{new}", "quota_size": -1, "quota_files": -1}]
        perms = {k: v for k, v in (u.get("permissions") or {}).items() if k != f"/{old}"}; perms[f"/{new}"] = ["*"]
        connect.sftpgo("PUT", f"/api/v2/users/{urllib.parse.quote(u['username'])}", {**u, "virtual_folders": vf, "permissions": perms})
    connect.sftpgo("DELETE", "/api/v2/folders/" + urllib.parse.quote(f"group-{old}"))
    hooks._known_folders.discard(f"group-{old}")

def _rename_album(old, new):
    if not os.environ.get("IMMICH_URL"): return
    import group_albums as ga
    key = ga.service_key()
    s, albums = ga.immich("GET", "/albums", key=key)
    a = next((a for a in albums or [] if a.get("albumName") == old and ga.MARK in (a.get("description") or "")), None)
    if a: ga.immich("PATCH", f"/albums/{a['id']}", {"albumName": new, "description": f"Shared with everyone in {new} {ga.MARK}"}, key=key)

MAX_CONTACTS = 60
def set_contacts(p, contacts):
    """The project's outside people (client, suppliers): [{name, email, role}], shared by the team."""
    out, seen = [], set()
    for c in contacts[:MAX_CONTACTS]:
        email = str(c.get("email") or "").strip().lower()[:200]
        if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email) or email in seen: continue
        seen.add(email)
        out.append({"email": email, "name": str(c.get("name") or "").strip()[:100], "role": str(c.get("role") or "").strip()[:60]})
    raw = json.dumps(out, ensure_ascii=False)
    if len(raw) > 12000: raise Error(400, "too many contacts")
    _set_attrs(p["id"], projectcontacts=raw); p["contacts"] = out
    return p

def set_status(p, status):
    if status not in ("active", "archived"): raise Error(400, "bad status")
    _set_attrs(p["id"], projectstatus=status)
    p["status"] = status; sync_tasks(p)
    return p

# ── Tasks (Vikunja): one project, owned by the service account, shared with the members ──
def sync_tasks(p):
    import vikunja_connect as vc
    state = vc.load(); jwt = vc.service_jwt(state)
    pid = p.get("tasks")
    if pid:
        s, cur = vc.vk("GET", f"/projects/{pid}", token=jwt)
        if s != 200: pid = None
    if not pid:
        s, cur = vc.vk("PUT", "/projects", {"title": p["name"], "description": f"Project {p['ref'] or ''} (kept by konbi Projects)".replace("  ", " ")}, token=jwt)
        if s not in (200, 201): raise RuntimeError(f"tasks project: {s}")
        pid = cur["id"]; _set_attrs(p["id"], tasksproject=pid); p["tasks"] = pid
    archived = p["status"] == "archived"
    if cur.get("title") != p["name"] or bool(cur.get("is_archived")) != archived:
        vc.vk("POST", f"/projects/{pid}", {**cur, "title": p["name"], "is_archived": archived}, token=jwt)
    s, shared = vc.vk("GET", f"/projects/{pid}/users", token=jwt)
    have = {u["username"] for u in shared or []}
    for u in set(p["members"]) - have:
        if u in state: vc.vk("PUT", f"/projects/{pid}/users", {"username": u, "permission": 1}, token=jwt)   # read & write
    for u in have - set(p["members"]):
        vc.vk("DELETE", f"/projects/{pid}/users/{urllib.parse.quote(u)}", token=jwt)

# ── Overview ───────────────────────────────────────────────────────
_keys = {}
def _sftpgo_key(uid):
    import connect
    if uid not in _keys:
        info = hooks.lookup(uid)
        _keys[uid] = connect.issue_key(uid, info[1] if info else "", name="konbi projects")
    return _keys[uid]

DIR_BIT = 0x80000000   # os.ModeDir in the "mode" SFTPGo lists
def is_dir(entry):
    return bool(entry.get("mode", 0) & DIR_BIT)

def recent_files(uid, p, limit=8):
    import connect
    out = []
    def walk(path, depth):
        s, items = connect.sftpgo("GET", "/api/v2/user/dirs?path=" + urllib.parse.quote(path), key=_sftpgo_key(uid))
        if s == 401: _keys.pop(uid, None)
        if s != 200: return
        for it in items or []:
            full = f"{path.rstrip('/')}/{it['name']}"
            if is_dir(it):
                if depth < 2: walk(full, depth + 1)
            else: out.append({"path": full, "name": it["name"], "size": it.get("size", 0), "modified": it.get("last_modified")})
    walk(f"/{p['name']}", 0)
    return sorted(out, key=lambda f: str(f["modified"] or ""), reverse=True)[:limit]

def open_tasks(uid, p, limit=8):
    import caldav_tokens as ct, vikunja_connect as vc
    if not p.get("tasks"): return []
    q = urllib.parse.urlencode({"filter": f"done = false && project = {p['tasks']}", "sort_by": "due_date", "order_by": "asc", "per_page": limit})
    s, tasks = vc.vk("GET", f"/tasks?{q}", token=ct._jwt(uid))
    return [{"id": t["id"], "title": t["title"], "due": t.get("due_date"), "priority": t.get("priority", 0),
             "assignees": [a.get("username") for a in t.get("assignees") or []]} for t in (tasks or []) if s == 200]

def public(p):
    return {k: p[k] for k in ("name", "slug", "ref", "status", "tasks", "contacts")} | {"members": [{"uid": u, "name": p["names"].get(u, u)} for u in p["members"]], "tag": f"p-{p['slug']}"}

def overview(uid, p):
    out = public(p)
    try: out["files"] = recent_files(uid, p)
    except Exception as e: out["files"] = None; print("projects: files:", type(e).__name__, flush=True)
    try: out["openTasks"] = open_tasks(uid, p)
    except Exception as e: out["openTasks"] = None; print("projects: tasks:", type(e).__name__, flush=True)
    try: out["album"] = album_of(p)
    except Exception as e: out["album"] = None; print("projects: album:", type(e).__name__, flush=True)
    return out

def album_of(p):
    """The group album Photos keeps for the project (group_albums.py): {id, count}."""
    if not os.environ.get("IMMICH_URL"): return None
    import group_albums as ga
    s, albums = ga.immich("GET", "/albums", key=ga.service_key())
    a = next((a for a in albums or [] if a.get("albumName") == p["name"] and ga.MARK in (a.get("description") or "")), None) if s == 200 else None
    return {"id": a["id"], "count": a.get("assetCount", 0)} if a else None

def loop():
    """Keep each project's Tasks sharing in line with LLDAP (members changed in the admin)."""
    time.sleep(30)
    while True:
        try:
            for p in all_projects(): sync_tasks(p)
        except Exception as e: print("projects sync:", str(e)[:200], flush=True)
        time.sleep(120)
