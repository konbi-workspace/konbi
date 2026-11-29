"""Live check on the dev stack (wiki decision 57), through the HTTP routes: a project made
from a folder in someone's own files; it follows the folder into shared space and through
a rename; no extra shared folder appears; a deleted folder shows as missing. Removes the
groups, folders and task lists it made.
  docker compose exec -T sftpgo-hooks python3 - < tests/check_linked_folders.py"""
import json, sys, time, urllib.error, urllib.parse, urllib.request
sys.path.insert(0, "/app")
import caldav_tokens as ct, connect, hooks, projects as pr, vikunja_connect as vc
import key_routes

stamp = int(time.time())
TOP, FOLDER, NAME = f"Linked check {stamp}", f"Client {stamp}", f"Check linked {stamp}"
RENAMED = f"Check relinked {stamp}"
ok = {}

KEYS = {p: ct.issue_for(p)("alice", hooks.lookup("alice")) for p in ("drive-projects", "projects")}   # as the plugins sign in

def key_for(method, path):                          # Drive's key where Drive may, Projects' elsewhere
    return KEYS["drive-projects" if key_routes.allowed("drive-projects", method, path.split("?", 1)[0]) else "projects"]

def api(method, path, body=None):
    req = urllib.request.Request("http://127.0.0.1:8004" + path, method=method, data=body and json.dumps(body).encode(),
                                 headers={"Authorization": "Bearer " + key_for(method, path), "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r: return r.status, json.load(r)
    except urllib.error.HTTPError as e: return e.code, json.load(e)

q = lambda s: urllib.parse.quote(s, safe="")
# A Drive key of our own: the service replaces its "konbi projects" key when it needs one.
MINE = connect.issue_key("alice", hooks.lookup("alice")[1], name="konbi check")
def drive(method, url, **params):
    return connect.sftpgo(method, f"/api/v2/user/{url}?{urllib.parse.urlencode(params)}", key=MINE)
def mkdir(p): return drive("POST", "dirs", path=p, mkdir_parents="true")[0]
def move(a, b): return drive("POST", "file-actions/move", path=a, target=b)[0]
def listed(p):
    s, items = drive("GET", "dirs", path=p)
    return sorted(i["name"] for i in items or []) if s == 200 else None
def state(p):
    s, r = api("GET", f"/project-folder?path={q(p)}")
    return r.get("state") if s == 200 else s

made = []
try:
    mkdir(f"/{TOP}/{FOLDER}/plans")
    req = urllib.request.Request(f"{connect.SFTPGO}/api/v2/user/files/upload?path={q(f'/{TOP}/{FOLDER}/quote.txt')}",
                                 data=b"quote", method="POST", headers={"X-SFTPGO-API-KEY": MINE, "Content-Type": "text/plain"})
    ok["folder and file"] = urllib.request.urlopen(req, timeout=20).status == 201
    s, st = api("GET", f"/project-folder?path={q(f'/{TOP}/{FOLDER}')}")
    ok["own folder is free"] = s == 200 and st["state"] == "free" and st["seenBy"] == ["alice"] and not st["team"]
    ok["home and team folder closed"] = state("/") == "closed" and state("/konbi") in ("closed", "contains")
    ok["no way out"] = state("/../bob") == 400 and state(f"/{TOP}/none") == 404

    s, p = api("POST", "/project-folder", {"path": f"/{TOP}/{FOLDER}", "name": NAME, "ref": "LNK-1", "members": ["bob"]})
    ok["project from the folder"] = s == 201 and sorted(m["uid"] for m in p["members"]) == ["alice", "bob"]
    slug = p["slug"]; made.append(NAME)
    ok["now a project"] = state(f"/{TOP}/{FOLDER}") == "project"
    ok["inside it"] = state(f"/{TOP}/{FOLDER}/plans") == "inside"
    ok["around it"] = state(f"/{TOP}") == "contains"
    ok["not twice"] = api("POST", "/project-folder", {"path": f"/{TOP}/{FOLDER}", "name": NAME + " 2"})[0] == 409

    def view(): return api("GET", f"/projects/{slug}")[1]
    o = view()
    ok["page shows the folder"] = o["folder"] == {"linked": True, "state": "ok", "path": f"/{TOP}/{FOLDER}", "unseen": ["Bob Test"], "seenBy": ["Alice Test"]}
    ok["page shows its files"] = [f["name"] for f in o["files"]] == ["quote.txt"]

    moved = f"/konbi/{FOLDER} moved"
    ok["moved to the team folder"] = move(f"/{TOP}/{FOLDER}", moved) == 200
    o = view()
    ok["project followed"] = o["folder"]["path"] == moved and [f["path"] for f in o["files"]] == [f"{moved}/quote.txt"]
    ok["seen by the team"] = "lip" in o["folder"]["seenBy"] and o["folder"]["unseen"] == ["Bob Test"]   # bob has no Drive
    ok["still a project there"] = state(moved) == "project" and state(f"/{TOP}") == "free"
    s, mine = api("GET", "/project-folders")
    ok["listed for saving"] = {"slug": slug, "name": NAME, "tag": f"p-{slug}", "path": moved} in mine

    time.sleep(70)                                                            # the group sync, each minute
    ok["no extra shared folder"] = listed(f"/{NAME}") is None and connect.sftpgo("GET", f"/api/v2/folders/{q('group-' + NAME)}")[0] == 404
    s, p = api("PUT", f"/projects/{slug}/settings", {"name": RENAMED, "ref": "LNK-2"}); made.append(RENAMED)
    ok["renamed project"] = s == 200 and p["name"] == RENAMED and view()["folder"]["path"] == moved
    time.sleep(70)
    ok["rename adds none"] = all(listed(f"/{n}") is None for n in made)

    drive("DELETE", "files", path=f"{moved}/quote.txt"); drive("DELETE", "dirs", path=f"{moved}/plans"); drive("DELETE", "dirs", path=moved)
    o = view()
    ok["deleted folder is missing"] = o["folder"]["state"] == "missing" and o["files"] == []
finally:
    state_ = vc.load()
    groups = []
    for p in pr.all_projects():
        if p["name"] in (NAME, RENAMED):
            if p.get("tasks"): vc.vk("DELETE", f"/projects/{p['tasks']}", token=vc.service_jwt(state_))
            groups.append(p["id"])
    for gid in groups: pr.gql("mutation($g: Int!) { deleteGroup(groupId: $g) { ok } }", g=gid)
    for base in (f"/{TOP}/{FOLDER}", f"/konbi/{FOLDER} moved"):
        for f in ("quote.txt",): drive("DELETE", "files", path=f"{base}/{f}")
        for d in ("/plans", ""): drive("DELETE", "dirs", path=base + d)
    drive("DELETE", "dirs", path=f"/{TOP}")
    for k in connect.sftpgo("GET", "/api/v2/apikeys?limit=500")[1] or []:
        if k.get("user") == "alice" and k.get("name") == "konbi check": connect.sftpgo("DELETE", f"/api/v2/apikeys/{k['id']}")
print(ok); print("linked folders ok:", bool(ok) and all(ok.values()))
sys.exit(0 if ok and all(ok.values()) else 1)
