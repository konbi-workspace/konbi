"""Live check on the dev stack (wiki decision 58), through the HTTP routes: alice keeps a
project's shared folder inside a folder of her own, moves that folder, signs in over WebDAV,
renames the project and moves it back. Nothing deletes the shared files by deleting her
folder. Removes what it made (the group's empty directory stays, as for any deleted group).
  docker compose exec -T -e P="$TEST_USER_PASSWORD" sftpgo-hooks python3 - < tests/check_shared_places.py"""
import base64, json, os, sys, time, urllib.error, urllib.parse, urllib.request
sys.path.insert(0, "/app")
import caldav_tokens as ct, connect, hooks, projects as pr, vikunja_connect as vc
import key_routes

stamp = int(time.time())
NAME, RENAMED = f"Check place {stamp}", f"Check placed {stamp}"
MINE_TOP = f"Places {stamp}"
ok = {}
KEYS = {p: ct.issue_for(p)("alice", hooks.lookup("alice")) for p in ("drive-projects", "projects")}   # as the plugins sign in
DRIVE = connect.issue_key("alice", hooks.lookup("alice")[1], name="konbi check")
q = lambda s: urllib.parse.quote(s, safe="")

def key_for(method, path):                          # Drive's key where Drive may, Projects' elsewhere
    return KEYS["drive-projects" if key_routes.allowed("drive-projects", method, path.split("?", 1)[0]) else "projects"]

def api(method, path, body=None):
    req = urllib.request.Request("http://127.0.0.1:8004" + path, method=method, data=body and json.dumps(body).encode(),
                                 headers={"Authorization": "Bearer " + key_for(method, path), "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r: return r.status, json.load(r)
    except urllib.error.HTTPError as e: return e.code, json.load(e)

def move(a, b):
    s, r = api("POST", "/drive/move", {"from": a, "to": b}); return "ok" if s == 200 else r.get("error")
def drive(method, url, **params):
    return connect.sftpgo(method, f"/api/v2/user/{url}?{urllib.parse.urlencode(params)}", key=DRIVE)
def listed(p):
    s, items = drive("GET", "dirs", path=p)
    return sorted(i["name"] for i in items or []) if s == 200 else None
def dav(method, path):
    auth = base64.b64encode(f"alice:{os.environ['P']}".encode()).decode()
    req = urllib.request.Request("http://sftpgo:10080" + urllib.parse.quote(path), method=method,
                                 headers={"Authorization": "Basic " + auth, "Depth": "1"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r: return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e: return e.code, ""
def shared(): return {s["name"]: s["path"] for s in api("GET", "/drive/shared")[1]}
def until(fn, seconds=90):
    for _ in range(seconds // 3):
        if fn(): return True
        time.sleep(3)
    return False

try:
    s, p = api("POST", "/projects", {"name": NAME, "members": []})
    ok["project made"] = s == 201; slug = p["slug"]
    ok["shared folder at the top"] = until(lambda: shared().get(NAME) == f"/{NAME}")
    req = urllib.request.Request(f"{connect.SFTPGO}/api/v2/user/files/upload?path={q(f'/{NAME}/plan.txt')}",
                                 data=b"plan", method="POST", headers={"X-SFTPGO-API-KEY": DRIVE, "Content-Type": "text/plain"})
    ok["a file in it"] = urllib.request.urlopen(req, timeout=20).status == 201
    drive("POST", "dirs", path=f"/{MINE_TOP}/Projets", mkdir_parents="true")
    ok["SFTPGo refuses it"] = drive("POST", "file-actions/move", path=f"/{NAME}", target=f"/{MINE_TOP}/Projets/{NAME}")[0] != 200

    here = f"/{MINE_TOP}/Projets/{NAME}"
    ok["moved into my folder"] = move(f"/{NAME}", here) == "ok"
    ok["listed there only"] = listed(here) == ["plan.txt"] and NAME not in listed("/") and shared()[NAME] == here
    ok["project page follows"] = api("GET", f"/projects/{slug}")[1]["folder"]["path"] == here
    ok["still its project"] = api("GET", f"/project-folder?path={q(here)}")[1].get("state") == "project"
    ok["my folder holds it"] = api("GET", f"/project-folder?path={q(f'/{MINE_TOP}')}")[1].get("state") == "contains"
    s, body = dav("PROPFIND", here + "/")                      # a password sign-in builds the user again
    ok["same over WebDAV"] = s == 207 and "plan.txt" in body and shared()[NAME] == here

    # Deleting my folder must not delete the shared files.
    ok["delete refused (web)"] = drive("DELETE", "dirs", path=f"/{MINE_TOP}")[0] != 200 and listed(here) == ["plan.txt"]
    s = dav("DELETE", f"/{MINE_TOP}/")[0]
    ok["delete refused (WebDAV)"] = s >= 400 and listed(here) == ["plan.txt"]
    print("WebDAV delete of the folder around it:", s)

    there = f"/{MINE_TOP}/Clients/{NAME}"
    ok["my folder renamed with it"] = move(f"/{MINE_TOP}/Projets", f"/{MINE_TOP}/Clients") == "ok" and listed(there) == ["plan.txt"]
    ok["not into a shared folder"] = move(there, f"/konbi/{NAME}") == "inside shared"
    ok["keeps its name"] = move(there, f"/{MINE_TOP}/Other") == "keeps name"
    ok["ordinary moves left alone"] = move("/konbi", f"/{MINE_TOP}/none") != "not shared" and move(f"/{MINE_TOP}/none", f"/{MINE_TOP}/x") == "not shared"
    time.sleep(70)                                             # the group sync, each minute
    ok["stays after the sync"] = listed(there) == ["plan.txt"] and shared()[NAME] == there

    s, p = api("PUT", f"/projects/{slug}/settings", {"name": RENAMED, "ref": ""})
    renamed = f"/{MINE_TOP}/Clients/{RENAMED}"
    ok["renamed project stays there"] = s == 200 and until(lambda: shared().get(RENAMED) == renamed and listed(renamed) == ["plan.txt"], 30)
    time.sleep(70)
    ok["and after the sync"] = shared().get(RENAMED) == renamed and NAME not in shared() and listed(renamed) == ["plan.txt"]
    ok["back to the top"] = move(renamed, f"/{RENAMED}") == "ok" and listed(f"/{RENAMED}") == ["plan.txt"]
    ok["my folder is free again"] = drive("DELETE", "dirs", path=f"/{MINE_TOP}")[0] == 200
finally:
    state = vc.load()
    for p in pr.all_projects():
        if p["name"] in (NAME, RENAMED):
            for f in (shared().get(p["name"]),):
                if f: drive("DELETE", "files", path=f"{f}/plan.txt")
            if p.get("tasks"): vc.vk("DELETE", f"/projects/{p['tasks']}", token=vc.service_jwt(state))
            pr.gql("mutation($g: Int!) { deleteGroup(groupId: $g) { ok } }", g=p["id"])
    drive("DELETE", "dirs", path=f"/{MINE_TOP}")
    for k in connect.sftpgo("GET", "/api/v2/apikeys?limit=500")[1] or []:
        if k.get("user") == "alice" and k.get("name") == "konbi check": connect.sftpgo("DELETE", f"/api/v2/apikeys/{k['id']}")
print(ok); print("shared places ok:", len(ok) == 21 and all(ok.values()))
sys.exit(0 if len(ok) == 21 and all(ok.values()) else 1)
