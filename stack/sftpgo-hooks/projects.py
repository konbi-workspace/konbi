"""Projects (bulwark-projects SPEC, wiki decision 54). A project is an LLDAP group with the
attribute "konbiproject" (its reference, or "-"), "projectstatus" (active | archived) and
"tasksproject" (the Vikunja project id). The group already gives its members a shared Drive
folder and a Photos album; this module adds a Tasks project shared with the members, and
the routes the Projects plugin uses (served by caldav_tokens.py, port 8004):
  GET  /projects                          my projects
  POST /projects {name, ref, members}     create (creator included)
  GET  /projects/<slug>                   one project + overview (files, tasks)
  PUT  /projects/<slug>/members {members} the team (only members may change it)
  PUT  /projects/<slug>/status {status}   active | archived
  GET  /people                            who can be added: [{uid, name, mail}]
Only members see a project. Nothing here reads anyone's mail."""
import json, os, re, threading, time, urllib.parse, urllib.request
import hooks

LLDAP = os.environ.get("LLDAP_HTTP_URL", "http://lldap:17170")
USER = os.environ.get("LLDAP_PROJECTS_USER", "konbi-projects")
PASSWORD = os.environ.get("LLDAP_PROJECTS_PASSWORD", "")
NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._ -]{0,63}$")
_lock = threading.Lock()
_tok = {"t": None, "at": 0}

class Error(Exception):
    def __init__(self, status, code): super().__init__(code); self.status, self.code = status, code

def slug(name):
    return re.sub(r"[^a-z0-9-]", "", re.sub(r"[\s_.]+", "-", name.strip().lower())).strip("-")[:60] or "project"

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
        out.append({"id": g["id"], "name": g["displayName"], "slug": slug(g["displayName"]), "ref": "" if ref == "-" else ref,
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

def create(uid, name, ref, members):
    name = re.sub(r"\s+", " ", str(name or "")).strip()
    if not NAME_RE.match(name): raise Error(400, "bad name")
    if name.lower() in hooks.SYSTEM_GROUPS or name.lower().startswith("lldap_") or name.lower() in ("konbi",): raise Error(400, "name taken")
    ref = re.sub(r"\s+", " ", str(ref or "")).strip()[:40]
    with _lock:
        existing = {g["displayName"].lower() for g in gql("{ groups { displayName } }")["groups"]}
        if name.lower() in existing or any(p["slug"] == slug(name) for p in all_projects()): raise Error(409, "name taken")
        members = _known(sorted(set([uid] + [str(m) for m in members or []])))
        gid = gql("mutation($n: String!) { createGroup(name: $n) { id } }", n=name)["createGroup"]["id"]
        _set_attrs(gid, konbiproject=ref or "-", projectstatus="active")
        p = {"id": gid, "name": name, "slug": slug(name), "ref": ref, "status": "active", "tasks": None, "members": [], "names": {}}
        set_members(p, members)
    return find(uid, p["slug"])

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

def recent_files(uid, p, limit=8):
    import connect
    out = []
    def walk(path, depth):
        s, items = connect.sftpgo("GET", "/api/v2/user/dirs?path=" + urllib.parse.quote(path), key=_sftpgo_key(uid))
        if s == 401: _keys.pop(uid, None)
        if s != 200: return
        for it in items or []:
            full = f"{path.rstrip('/')}/{it['name']}"
            if it.get("type") == 2 or (it.get("mode", 0) & 0o40000) or it.get("is_dir"):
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
    return {k: p[k] for k in ("name", "slug", "ref", "status", "tasks")} | {"members": [{"uid": u, "name": p["names"].get(u, u)} for u in p["members"]], "tag": f"p-{p['slug']}"}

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
