"""Live check on the dev stack (wiki decision 111): on the running service each plugin's key
opens its own plugin's routes and gets 403 on the others'. Only reads. The keys it issues
replace alice's; her plugins are given new ones on their next call.
  docker compose exec -T sftpgo-hooks python3 - < tests/check_key_routes.py"""
import sys, urllib.error, urllib.request
sys.path.insert(0, "/app")
import caldav_tokens as ct, hooks, key_routes

ROUTES = ["/caldav/tokens", "/mail-prefs", "/sort-prefs", "/projects", "/people", "/linking", "/project-folders", "/drive/shared"]
keys = {p: ct.issue_for(p)("alice", hooks.lookup("alice")) for p in key_routes.ROUTES}

def status(key, path):
    req = urllib.request.Request("http://127.0.0.1:8004" + path, headers={"Authorization": "Bearer " + key} if key else {})
    try:
        with urllib.request.urlopen(req, timeout=60) as r: return r.status
    except urllib.error.HTTPError as e: return e.code

good = True
for purpose, key in keys.items():
    got = {path: status(key, path) for path in ROUTES}
    want = {path: 200 if key_routes.allowed(purpose, "GET", path) else 403 for path in ROUTES}
    wrong = {path: got[path] for path in ROUTES if got[path] != want[path]}
    print(f"{purpose}: opens {[p for p in ROUTES if got[p] == 200]}", f"WRONG {wrong}" if wrong else "")
    good &= not wrong
good &= status("", "/projects") == 401 and status("nonsense", "/projects") == 401
print("key routes ok:", good)
sys.exit(0 if good else 1)
