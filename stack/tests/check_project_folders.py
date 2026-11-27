"""Live check of the Projects service on the dev stack (SPEC P2), through its HTTP routes: a
shared folder becomes a project; a rename keeps its files; a new group with the old name
gets an empty folder of its own. Removes the groups, folders and task lists it made.
  docker compose exec -T sftpgo-hooks python3 - < tests/check_project_folders.py"""
import json, sys, time, urllib.error, urllib.parse, urllib.request
sys.path.insert(0, "/app")
import caldav_tokens as ct, connect, hooks, projects as pr, vikunja_connect as vc

stamp = int(time.time())
OLD, NEW = f"Check folder {stamp}", f"Check été {stamp}"
ok, made = {}, []

KEY = ct.issue_for("projects")("alice", hooks.lookup("alice"))   # as the plugin signs in (replaced on its next call)

def api(method, path, body=None):
    req = urllib.request.Request("http://127.0.0.1:8004" + path, method=method, data=body and json.dumps(body).encode(),
                                 headers={"Authorization": "Bearer " + KEY, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r: return r.status, json.load(r)
    except urllib.error.HTTPError as e: return e.code, json.load(e)

def q(s): return urllib.parse.quote(s)
def directory(group):
    status, folder = connect.sftpgo("GET", f"/api/v2/folders/{q('group-' + group)}")
    return folder["mapped_path"] if status == 200 else None
def files(path):
    s, items = connect.sftpgo("GET", "/api/v2/user/dirs?path=" + q(path), key=pr._sftpgo_key("alice"))
    return sorted(i["name"] for i in items or []) if s == 200 else None
def wait(fn, seconds=100):
    for _ in range(seconds // 2):
        if fn(): return True
        time.sleep(2)
    return False

try:
    gid = pr.gql("mutation($n: String!) { createGroup(name: $n) { id } }", n=OLD)["createGroup"]["id"]; made.append(gid)
    pr.gql("mutation($u: String!, $g: Int!) { addUserToGroup(userId: $u, groupId: $g) { ok } }", u="alice", g=gid)
    ok["offered"] = OLD in api("GET", "/projects/folders")[1]
    ok["folder mounted"] = wait(lambda: files(f"/{OLD}") == [])              # the group sync, each minute
    req = urllib.request.Request(f"{connect.SFTPGO}/api/v2/user/files/upload?path={urllib.parse.quote(f'/{OLD}/plan.txt', safe='')}",
                                 data=b"plan", method="POST", headers={"X-SFTPGO-API-KEY": pr._sftpgo_key("alice"), "Content-Type": "text/plain"})
    ok["file"] = urllib.request.urlopen(req, timeout=20).status == 201
    status, p = api("POST", "/projects/adopt", {"name": OLD, "ref": "CHK-1"})
    ok["adopted"] = status == 201 and [m["uid"] for m in p["members"]] == ["alice"] and bool(p["tasks"])
    slug = p["slug"]
    ok["no longer offered"] = OLD not in api("GET", "/projects/folders")[1]
    status, p = api("PUT", f"/projects/{slug}/settings", {"name": NEW, "ref": "CHK-2"})
    ok["renamed, slug kept"] = status == 200 and p["name"] == NEW and p["slug"] == slug and p["ref"] == "CHK-2"
    ok["files follow"] = wait(lambda: files(f"/{NEW}") == ["plan.txt"])
    ok["old slug stays taken"] = api("POST", "/projects", {"name": OLD})[0] == 409
    # Someone makes a group with the old name: it must not see the renamed project's files.
    other = pr.gql("mutation($n: String!) { createGroup(name: $n) { id } }", n=OLD)["createGroup"]["id"]; made.append(other)
    pr.gql("mutation($u: String!, $g: Int!) { addUserToGroup(userId: $u, groupId: $g) { ok } }", u="alice", g=other)
    ok["old name, empty folder"] = wait(lambda: files(f"/{OLD}") == [])
    ok["separate directories"] = None not in (directory(OLD), directory(NEW)) and directory(OLD) != directory(NEW)
    ok["renamed files untouched"] = files(f"/{NEW}") == ["plan.txt"]
finally:
    state = vc.load()
    for p in pr.all_projects():
        if p["id"] in made and p.get("tasks"): vc.vk("DELETE", f"/projects/{p['tasks']}", token=vc.service_jwt(state))
    try: connect.sftpgo("DELETE", f"/api/v2/user/files?path={urllib.parse.quote(f'/{NEW}/plan.txt', safe='')}", key=pr._sftpgo_key("alice"))
    except Exception as e: print("cleanup file:", e)
    for gid in made: pr.gql("mutation($g: Int!) { deleteGroup(groupId: $g) { ok } }", g=gid)
    time.sleep(70)                                                            # the sync unmounts them
    for n in (OLD, NEW): connect.sftpgo("DELETE", f"/api/v2/folders/{q('group-' + n)}")
print(ok); print("project folders ok:", bool(ok) and all(ok.values()))
sys.exit(0 if ok and all(ok.values()) else 1)
