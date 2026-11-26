"""listmonk for the Newsletter plugin: a role with what the plugin needs (no users,
roles, settings changes, SQL queries) and an API user `bulwark` with it. Prints
the token as LISTMONK_API_TOKEN=... when it creates the user (a token is only shown
once; to get a new one, delete the user in listmonk and run this again).

Runs inside the Docker network (listmonk isn't published):
  docker run --rm --network konbi_default -e LISTMONK_ADMIN_PASSWORD -v $PWD/scripts:/s:ro \
    python:3.13-alpine python -I /s/setup-listmonk.py
"""
import http.cookiejar, json, os, re, sys, urllib.parse, urllib.request

BASE = os.environ.get("LISTMONK_URL", "http://listmonk:9000")
ROLE = "Newsletter plugin"
PERMS = [
    "lists:get_all", "lists:manage_all",
    "subscribers:get", "subscribers:get_all", "subscribers:manage", "subscribers:import",
    "campaigns:get", "campaigns:get_all", "campaigns:manage", "campaigns:manage_all",
    "campaigns:send", "campaigns:get_analytics",
    "templates:get", "templates:manage", "media:get", "media:manage",
    "bounces:get", "bounces:manage", "settings:get",
]

jar = http.cookiejar.CookieJar()
web = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))

def call(method, path, body=None, form=None):
    data, headers = None, {}
    if form is not None:
        data = urllib.parse.urlencode(form).encode()
        headers["Content-Type"] = "application/x-www-form-urlencoded"
    elif body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(BASE + path, data=data, method=method, headers=headers)
    with web.open(req) as r:
        raw = r.read()
    return json.loads(raw) if raw[:1] in (b"{", b"[") else raw

def login():
    page = web.open(BASE + "/admin/login").read().decode()
    nonce = re.search(r'name="nonce" value="([^"]*)"', page)
    call("POST", "/admin/login", form={
        "username": "admin", "password": os.environ["LISTMONK_ADMIN_PASSWORD"],
        "nonce": nonce.group(1) if nonce else "", "next": "/admin"})

def main():
    login()
    roles = call("GET", "/api/roles/users")["data"]
    role = next((r for r in roles if r["name"] == ROLE), None)
    if role:
        call("PUT", f"/api/roles/users/{role['id']}", {"name": ROLE, "permissions": PERMS})
    else:
        role = call("POST", "/api/roles/users", {"name": ROLE, "permissions": PERMS})["data"]
    print(f"role '{ROLE}': id {role['id']}, {len(PERMS)} permissions", file=sys.stderr)
    users = call("GET", "/api/users")["data"]
    user = next((u for u in users if u["username"] == "bulwark"), None)
    if user:
        call("PUT", f"/api/users/{user['id']}", {**{k: user[k] for k in ("username", "name", "email", "type", "status")},
                                                 "user_role_id": role["id"], "list_role_id": None})
        print("API user 'bulwark' exists (token unchanged)", file=sys.stderr)
        return
    made = call("POST", "/api/users", {"username": "bulwark", "name": "Bulwark Newsletter plugin",
                                       "email": "", "type": "api", "status": "enabled",
                                       "user_role_id": role["id"], "list_role_id": None})["data"]
    print(f"LISTMONK_API_TOKEN=bulwark:{made['password']}")

if __name__ == "__main__":
    main()
