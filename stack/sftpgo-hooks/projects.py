"""Projects (bulwark-projects SPEC, wiki decision 54). A project is an LLDAP group with the
attribute "konbiproject" (its reference, or "-"), "projectstatus" (active | archived),
"tasksproject" (the Vikunja project id), "projectslug" (kept through renames: it is in the
URL and the mail tag), "projectcontacts" (JSON) and "projectfolder" (JSON: the Drive folder
it was made from, project_folders.py; without it the group's shared folder is the
project's). The group already gives its members that shared folder and a Photos album; this
module adds a Tasks project shared with the members, and
the routes the Projects plugin uses (served by caldav_tokens.py, port 8004):
  GET  /projects                          my projects
  POST /projects {name, ref, members}     create (creator included)
  GET  /projects/folders                  my shared folders that aren't projects yet
  POST /projects/adopt {name, ref}        make one of them a project
  GET  /project-folder?path=/a/b          can this Drive folder become a project, or is it one
  POST /project-folder {path, name, ref, members}   a project from that folder
  GET  /project-folders                   my active projects and where I see their folders
  GET  /projects/<slug>                   one project + overview (files, tasks, album)
  GET  /project-covers                    {slug: photo id}: my projects that have a photo
  GET  /projects/<slug>/cover             that photo (an image, about 1440 px)
  GET  /projects/<slug>/photos            its newest photos and videos
  GET  /projects/<slug>/photos/<id>       a thumbnail of one of them
  POST /projects/<slug>/summary {lang, today, emails, refresh}  my AI summary (ai_summary.py)
  GET  /projects/<slug>/summary           the same, once written
  PUT  /projects/<slug>/members {members} the team (only members may change it)
  PUT  /projects/<slug>/contacts {contacts} outside people: [{name, email, role}]
  PUT  /projects/<slug>/settings {name, ref} rename; folder, album and Tasks project follow
  PUT  /projects/<slug>/status {status}   active | archived
  GET  /people                            who can be added: [{uid, name, mail}]
  GET, PUT /linking {on}                  add my new emails to projects (mail_linker.py)
Only members see a project. This module reads no mail (mail_linker.py labels it)."""
import hashlib, hmac, json, os, re, threading, time, unicodedata, urllib.error, urllib.parse, urllib.request
import hooks
import places
import project_folders as pf

LLDAP = os.environ.get("LLDAP_HTTP_URL", "http://lldap:17170")
USER = os.environ.get("LLDAP_PROJECTS_USER", "konbi-projects")
PASSWORD = os.environ.get("LLDAP_PROJECTS_PASSWORD", "")
NAME_RE = hooks.GROUP_RE   # accents allowed: "Rénovation Café Lumière"
_lock = threading.Lock()
_create_lock = threading.Lock()     # one project from a folder at a time (check, then create)
_tok = {"t": None, "at": 0}

class Error(Exception):
    def __init__(self, status, code): super().__init__(code); self.status, self.code = status, code

def slug(name):
    """URL and tag id: "Rénovation Café Lumière" -> "renovation-cafe-lumiere"."""
    plain = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    s = re.sub(r"-{2,}", "-", re.sub(r"[^a-z0-9-]", "", re.sub(r"[\s_.'&()]+", "-", plain.strip().lower()))).strip("-")[:60] or "project"
    return f"{s}-project" if s in ("folders", "adopt") else s      # routes under /projects/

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
        try: folder = json.loads(_attr(g, "projectfolder") or "null")
        except ValueError: folder = None
        out.append({"id": g["id"], "folder": folder, "name": g["displayName"], "slug": _attr(g, "projectslug") or slug(g["displayName"]), "ref": "" if ref == "-" else ref,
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
    try: hooks.sync_folders(want | have)                # Drive now, not at the next sync
    except Exception as e: print("projects: drive:", type(e).__name__, flush=True)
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

def _new_project(uid, name, ref, members, folder=None):
    """The group and its attributes, then the people (so a linked project's group is known
    as such before anyone gets it as a shared folder). Call with _lock held."""
    existing = {g["displayName"].lower() for g in gql("{ groups { displayName } }")["groups"]}
    if name.lower() in existing or any(p["slug"] == slug(name) for p in all_projects()): raise Error(409, "name taken")
    members = _known(sorted(set([uid] + [str(m) for m in members or []])))
    gid = gql("mutation($n: String!) { createGroup(name: $n) { id } }", n=name)["createGroup"]["id"]
    attrs = {"konbiproject": ref or "-", "projectstatus": "active", "projectslug": slug(name)}
    if folder: attrs["projectfolder"] = json.dumps(folder, ensure_ascii=False)
    _set_attrs(gid, **attrs)
    set_members({"id": gid, "name": name, "slug": slug(name), "ref": ref, "status": "active", "tasks": None, "members": [], "names": {}, "contacts": [], "folder": folder}, members)
    return find(uid, slug(name))

def create(uid, name, ref, members):
    name, ref = clean_name(name), clean_ref(ref)
    with _lock: return _new_project(uid, name, ref, members)

# ── Drive folders ───────────────────────────────────────────────────
class Drive:
    """Who sees what in Drive now: the shared folders' directories and their people."""
    def __init__(self, projects):
        import connect
        s, folders = connect.sftpgo("GET", "/api/v2/folders?limit=500")
        if s != 200: raise Error(502, "upstream")
        self.dirs = {f["name"][6:]: f["mapped_path"] for f in folders or [] if f["name"].startswith("group-")}
        groups = {g["displayName"]: [u["id"] for u in g["users"]] for g in gql("{ groups { displayName users { id } } }")["groups"]}
        self.users = groups.get(hooks.FILES_GROUP, [])
        linked = {p["name"] for p in projects if p["folder"]}
        self.shared = {n: m for n, m in groups.items() if n in self.dirs and n not in linked
                       and n not in hooks.SYSTEM_GROUPS and not n.startswith("lldap_")}
        self.places = places.load()          # where each person keeps their shared folders

    def roots(self, uid):
        if uid not in self.users: return []                           # no Drive for them
        return [(f"{pf.HOME_ROOT}/{uid}", "/")] + [(self.dirs[n], places.where(uid, n, self.places))
                                                   for n, m in self.shared.items() if uid in m]

    def seen_by(self, path):
        return [u for u in self.users if pf.to_drive(self.roots(u), path)]

def project_dir(p, drive):
    """The directory of a project's folder now, or None. Saves a linked folder's new place."""
    if not p["folder"]: return drive.dirs.get(p["name"])
    before = dict(p["folder"])
    path = pf.locate(p["folder"])
    if p["folder"] != before: _set_attrs(p["id"], projectfolder=json.dumps(p["folder"], ensure_ascii=False))
    return path

def folder_state(uid, vpath):
    """What a Drive folder (as uid sees it) is to Projects:
    free (can become one; "team": a shared folder itself, taken over as a whole),
    project / inside (it is, or is in, one of my projects), taken (someone else's),
    contains (a project's folder is in it), closed (the home or the team folder itself)."""
    vpath = pf.normal(vpath)
    if not vpath: raise Error(400, "bad path")
    projects = all_projects(); drive = Drive(projects)
    roots = drive.roots(uid)
    disk = pf.to_disk(roots, vpath)
    if not disk: raise Error(404, "not found")
    name = vpath.rsplit("/", 1)[-1]
    team = any(mount == vpath and vpath != "/" for _, mount in roots)
    out = {"state": "closed", "path": vpath, "name": name, "team": team}
    if vpath == "/": return out
    where = [(p, d) for p in projects for d in [project_dir(p, drive)] if d]
    around = [(p, d) for p, d in where if pf.within(disk, d)]
    if around:
        p, d = max(around, key=lambda x: len(x[1]))                  # the innermost one
        if uid not in p["members"]: return out | {"state": "taken"}
        return out | {"state": "project" if d == disk else "inside", "project": {"slug": p["slug"], "name": p["name"]}}
    held = [disk] + [d for d, mount in roots if mount != vpath and pf.within(mount, vpath)]   # shared folders kept in it
    if any(pf.within(d, h) for p, d in where for h in held): return out | {"state": "contains"}
    if team and name.lower() == "konbi": return out
    return out | {"state": "free", "seenBy": drive.seen_by(disk)}

def create_from_folder(uid, vpath, name, ref, members):
    """A project from a folder that stays where it is. A shared folder is taken over as a
    whole, with its people (adopt)."""
    with _create_lock:
        st = folder_state(uid, vpath)
        if st["state"] != "free": raise Error(409, "folder taken")
        if st["team"]: return adopt(uid, st["name"], ref)
        name, ref = clean_name(name), clean_ref(ref)
        disk = pf.to_disk(Drive(all_projects()).roots(uid), st["path"])
        ident = disk and pf.identity(disk)
        if not ident: raise Error(404, "not found")
        with _lock: return _new_project(uid, name, ref, members, {"path": disk, **ident})

def my_folders(uid):
    """My active projects and where I see their folders (Drive opens "save here" there)."""
    projects = all_projects(); drive = Drive(projects); out = []
    for p in projects:
        if uid not in p["members"] or p["status"] != "active": continue
        d = project_dir(p, drive)
        out.append({"slug": p["slug"], "name": p["name"], "tag": f"p-{p['slug']}",
                    "path": pf.to_drive(drive.roots(uid), d) if d else None})
    return out

def folder_view(uid, p):
    """The project's folder for its page: {linked, state: ok | hidden | missing, path,
    unseen: members who can't see it, seenBy: people who can}."""
    drive = Drive(all_projects()); d = project_dir(p, drive)
    if not d: return {"linked": bool(p["folder"]), "state": "missing", "path": None, "unseen": [], "seenBy": []}
    if not p["folder"]:
        return {"linked": False, "state": "ok", "path": pf.to_drive(drive.roots(uid), d) or f"/{p['name']}", "unseen": [], "seenBy": []}
    path = pf.to_drive(drive.roots(uid), d)
    name = lambda u: p["names"].get(u, u)
    return {"linked": True, "state": "ok" if path else "hidden", "path": path,
            "unseen": [name(u) for u in p["members"] if not pf.to_drive(drive.roots(u), d)],
            "seenBy": [name(u) for u in drive.seen_by(d)]}

_renamed = {}      # a linked project's old group name -> when: not a shared folder either
_linked = set()

def linked_groups():
    """Groups that must not get a shared folder: projects made from a Drive folder."""
    global _linked
    try: _linked = {p["name"] for p in all_projects() if p["folder"]}
    except Exception as e: print("projects: linked groups:", type(e).__name__, flush=True)   # keep what we knew
    return _linked | {n for n, at in _renamed.items() if time.monotonic() - at < 300}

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
        projects = all_projects()
        if any(p["slug"] == slug(name) for p in projects): raise Error(409, "name taken")
        drive = Drive(projects); top = drive.dirs.get(name)
        if top and any(pf.within(d, top) for p in projects if p["folder"] for d in [project_dir(p, drive)] if d):
            raise Error(409, "folder taken")                          # a project's folder is in it
        _set_attrs(g["id"], konbiproject=clean_ref(ref) or "-", projectstatus="active", projectslug=slug(name))
    p = find(uid, slug(name)); sync_tasks(p)
    return p

def rename(p, name, ref=None):
    """New name (and reference): the group, the Drive folder (same files), the album and the
    Tasks project follow. The slug, and so the mail tag, stays."""
    old = p["name"]
    if name != old:
        name = clean_name(name)
        with _lock, places.lock:                        # the group sync waits for both renames
            others = {g["displayName"].lower() for g in gql("{ groups { id displayName } }")["groups"] if g["id"] != p["id"]}
            if name.lower() in others: raise Error(409, "name taken")
            if p["folder"]: _renamed[old] = time.monotonic()          # its own folder keeps its name
            else: _move_folder(old, name)
            gql("mutation($g: UpdateGroupInput!) { updateGroup(group: $g) { ok } }", g={"id": p["id"], "displayName": name})
            _rename_album(old, name)
        p["name"] = name
    if ref is not None:
        p["ref"] = clean_ref(ref); _set_attrs(p["id"], konbiproject=p["ref"] or "-")
    _set_attrs(p["id"], projectslug=p["slug"])
    sync_tasks(p)
    return p

def _move_folder(old, new):
    """SFTPGo: a folder object with the new name on the old directory, so no file moves.
    Everyone keeps it where it was in their Drive."""
    import connect
    s, f = connect.sftpgo("GET", "/api/v2/folders/" + urllib.parse.quote(f"group-{old}"))
    if s == 404: return                                      # no folder yet: made under the new name
    if s != 200: raise Error(502, "upstream")
    # A folder left under the new name holds someone else's files: don't take it over.
    if connect.sftpgo("GET", "/api/v2/folders/" + urllib.parse.quote(f"group-{new}"))[0] != 404: raise Error(409, "name taken")
    s, _ = connect.sftpgo("POST", "/api/v2/folders", {"name": f"group-{new}", "mapped_path": f["mapped_path"], "description": f"Shared folder of the LLDAP group {new}"})
    if s not in (200, 201): raise Error(502, "upstream")
    hooks._known_folders.add(f"group-{new}")
    places.renamed(old, new)
    s, users = connect.sftpgo("GET", "/api/v2/users?limit=500")
    for u in users or []:
        shared = list(places.mounted(u).values())
        if old in shared: places.apply(u, [new if g == old else g for g in shared])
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

def _list(uid, path):
    """A Drive folder as uid lists it; a key that stopped working is replaced once."""
    import connect
    for again in (False, True):
        s, items = connect.sftpgo("GET", "/api/v2/user/dirs?path=" + urllib.parse.quote(path), key=_sftpgo_key(uid))
        # SFTPGo answers a revoked or replaced API key with 400, not 401.
        bad_key = s == 401 or (s in (400, 403) and "api key" in str((items or {}).get("error", "")).lower())
        if again or not bad_key: return s, items
        _keys.pop(uid, None)

DIR_BIT = 0x80000000   # os.ModeDir in the "mode" SFTPGo lists
def is_dir(entry):
    return bool(entry.get("mode", 0) & DIR_BIT)

def recent_files(uid, folder, limit=8):
    out = []
    def walk(path, depth):
        s, items = _list(uid, path)
        if s != 200:
            if depth == 0: raise Error(502, "upstream")      # "unavailable", never "empty"
            return
        for it in items or []:
            full = f"{path.rstrip('/')}/{it['name']}"
            if is_dir(it):
                if depth < 2: walk(full, depth + 1)
            else: out.append({"path": full, "name": it["name"], "size": it.get("size", 0), "modified": it.get("last_modified")})
    walk(folder, 0)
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
    try:
        out["folder"] = folder_view(uid, p)
        out["files"] = recent_files(uid, out["folder"]["path"]) if out["folder"]["state"] == "ok" else []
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
    a = ga.albums().get(p["name"])
    return {"id": a["id"], "count": a.get("assetCount", 0)} if a else None

def covers(uid):
    """The photos behind my projects' cards: {slug: photo id}, the cover of each project's
    album (chosen in Photos). Only for people who use Photos."""
    if not os.environ.get("IMMICH_URL"): return {}
    import group_albums as ga
    if uid not in ga.files_members(): return {}
    albums = ga.albums()
    found = {p["slug"]: (albums.get(p["name"]) or {}).get("albumThumbnailAssetId") for p in mine(uid)}
    return {slug: photo for slug, photo in found.items() if photo}

def cover_image(uid, p):
    """(bytes, content type) of one of my projects' cover photo."""
    import group_albums as ga, immich_connect as ic
    photo = covers(uid).get(p["slug"])
    found = ic.image(photo, ga.service_key()) if photo else None
    if not found: raise Error(404, "no cover")
    return found

PHOTOS_SHOWN = 24

def _in_album(uid, p, **query):
    """Photos and videos of my project's album, newest first (a search in that album only)."""
    import group_albums as ga, immich_connect as ic
    album = ga.albums().get(p["name"]) if os.environ.get("IMMICH_URL") and uid in ga.files_members() else None
    if not album: raise Error(404, "no photos")
    status, found = ic.immich("POST", "/search/metadata", {"albumIds": [album["id"]], "order": "desc", **query}, key=ga.service_key())
    if status == 400: return []                       # not a photo id
    if status != 200: raise Error(502, "upstream")
    return found["assets"]["items"]

def photos(uid, p):
    """The newest photos and videos of my project: [{id, name, video, duration (ms)}]."""
    return [{"id": a["id"], "name": a.get("originalFileName") or "", "video": a.get("type") == "VIDEO",
             "duration": a.get("duration") if a.get("type") == "VIDEO" else None} for a in _in_album(uid, p, size=PHOTOS_SHOWN)]

def photo_thumbnail(uid, p, photo):
    """(bytes, content type) of a small picture of one photo or video of my project. The
    service's key sees every group album, so the photo must be in this project's."""
    import group_albums as ga, immich_connect as ic
    if not any(a["id"] == photo for a in _in_album(uid, p, id=photo, size=1)): raise Error(404, "not found")
    found = ic.image(photo, ga.service_key(), size="thumbnail")
    if not found: raise Error(404, "not found")
    return found

def chat(uid, p):
    """The newest messages of my project's room in Chat (the Chat service reads them as me):
    {access, room, messages}. access False: I don't have Chat. {}: no Chat on this server
    (the page then shows no conversation)."""
    url, secret = os.environ.get("CHAT_SERVICE_URL", ""), os.environ.get("PROVISION_SECRET", "").encode()
    if not url or not secret: return {}
    body = json.dumps({"username": uid, "project": p["name"], "ts": int(time.time())}).encode()
    req = urllib.request.Request(url + "/project-messages", body, {"Content-Type": "application/json",
                                 "X-Provision-Signature": hmac.new(secret, body, hashlib.sha256).hexdigest()})
    try:
        with urllib.request.urlopen(req, timeout=20) as r: return {"access": True, **json.load(r)}
    except urllib.error.HTTPError as e:
        if e.code == 403: return {"access": False, "room": None, "messages": []}
        raise Error(502, "upstream")
    except (OSError, ValueError): raise Error(502, "upstream")

def loop():
    """Keep each project's Tasks sharing in line with LLDAP (members changed in the admin)."""
    time.sleep(30)
    while True:
        try:
            for p in all_projects(): sync_tasks(p)
        except Exception as e: print("projects sync:", str(e)[:200], flush=True)
        time.sleep(120)
