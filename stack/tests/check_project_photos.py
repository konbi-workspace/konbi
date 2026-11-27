"""Live check on the dev stack (wiki decisions 61, 62): through the HTTP routes, a member who
uses Photos lists a project's photos and gets their pictures; nobody gets a photo of another
project through this one; people who aren't members, or don't use Photos, get nothing.
Needs photos in the albums of "Dupont villa" and "Martin office fit-out".
  docker compose exec -T sftpgo-hooks python3 - < tests/check_project_photos.py"""
import json, sys, urllib.error, urllib.request
sys.path.insert(0, "/app")
import caldav_tokens as ct, hooks, projects as pr

ok = {}
keys = {u: ct.issue_for("drive-projects")(u, hooks.lookup(u)) for u in ("alice", "bob")}

def get(user, path):
    req = urllib.request.Request("http://127.0.0.1:8004" + path, headers={"Authorization": "Bearer " + keys[user]})
    try:
        with urllib.request.urlopen(req, timeout=60) as r: return r.status, r.headers.get_content_type(), r.read()
    except urllib.error.HTTPError as e: return e.code, "", b""

mine = json.loads(get("alice", "/projects/dupont-villa/photos")[2])
theirs = json.loads(get("alice", "/projects/martin-office-fit-out/photos")[2])
ok["list"] = len(mine) >= 4 and all(set(x) == {"id", "name", "video", "duration"} for x in mine)
ok["video listed"] = any(x["video"] and x["duration"] for x in mine)
for x in [mine[0], mine[-1]]:
    s, kind, raw = get("alice", f"/projects/dupont-villa/photos/{x['id']}")
    ok[f"picture of {x['name']}"] = s == 200 and kind.startswith("image/") and 500 < len(raw) < 200_000
ok["cover"] = get("alice", "/projects/dupont-villa/cover")[:2] == (200, "image/jpeg")
ok["other project's photo refused"] = get("alice", f"/projects/dupont-villa/photos/{theirs[0]['id']}")[0] == 404
ok["nonsense refused"] = get("alice", "/projects/dupont-villa/photos/abc")[0] == 404 and get("alice", "/projects/dupont-villa/photos/..%2F..")[0] == 404
ok["not a member"] = get("bob", "/projects/martin-office-fit-out/photos")[0] == 403 and get("bob", f"/projects/martin-office-fit-out/photos/{theirs[0]['id']}")[0] == 403
ok["member without Photos"] = get("bob", "/projects/dupont-villa/photos")[0] == 404 and get("bob", f"/projects/dupont-villa/photos/{mine[0]['id']}")[0] == 404 and json.loads(get("bob", "/project-covers")[2]) == {}
print(ok); good = len(ok) == 9 and all(ok.values()); print("project photos ok:", good)
sys.exit(0 if good else 1)
