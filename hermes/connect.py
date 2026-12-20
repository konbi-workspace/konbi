#!/usr/bin/env python3
"""Hermes' own keys to Drive, Photos and Mémos (data/.env), and the konbi tool and skill in data/.
Calendar and contacts use its mail password. Idempotent: a stored key is kept. Run on the server
after setup.py: python3 -I ~/konbi/hermes/connect.py"""
import json, os, secrets, shutil, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
STACK = os.path.join(HERE, "..", "stack")
DOTENV = os.path.join(HERE, "data", ".env")

DRIVE = """
import connect
print(connect.issue_key("hermes", "hermes@%s", name="Hermes"))
"""
# No delete, no sharing links, no people: what it takes to look, fetch, add and file in albums.
PHOTOS = """
import immich_connect
may = ["asset.read", "asset.view", "asset.download", "asset.upload", "album.create", "album.read",
       "album.update", "albumAsset.create", "user.read", "server.about"]
info = ("hermes", "hermes@%s", None, None, "Hermes")
print(immich_connect.ImmichBackend().issue("hermes", info, name="Hermes", permissions=may))
"""
# Not recorded in chat-service's state: it archives the recorded accounts of people outside the team.
MEMOS = """
import json, sys, memos
q = json.load(sys.stdin)
admin = memos.admin()
if not memos._find("hermes", admin):
    memos.api("POST", "/api/users", {"username": "hermes", "password": q["password"], "displayName": "Hermes",
                                     "email": q["mail"], "role": "USER"}, admin)
else:
    memos._update("hermes", admin, password=q["password"])
session = memos.sign_in("hermes", q["password"])
made = memos.api("POST", "/api/users/hermes/personalAccessTokens", {"description": "Hermes", "expiresInDays": 0}, session)
print(made["token"])
"""

# Drive can't share a whole home: one folder of Hermes', shared with the owner, read and write.
SHARE = """
import shares
print(shares.share("hermes", "/partage", [{"type": "user", "id": "%s", "right": "rw"}]))
"""

# The task list "Hermes" of its own account, shared with the owner to read and write.
TASKS = """
import sys, urllib.parse, urllib.request, xml.etree.ElementTree as X; sys.path.insert(0, '/opt/data/konbi'); import konbi
accounts, req = konbi.jmap(konbi.CAL)
acc = next(i for i, who in accounts.items() if who == konbi.E["EMAIL_ADDRESS"])
if not any(c["name"] == "Hermes" for c in req(acc, "Calendar/get", {})["list"]):
    req(acc, "Calendar/set", {"create": {"h": {"name": "Hermes", "color": "#8b95a7"}}})
# Shared by CalDAV ACL: a private directory gives JMAP nobody to share with, the address is enough here.
me, owner = konbi.E["EMAIL_ADDRESS"], sys.argv[1]
base = konbi.E["KONBI_JMAP_URL"].split("/jmap")[0]
auth = "Basic " + konbi.base64.b64encode(f"{me}:{konbi.E['EMAIL_PASSWORD']}".encode()).decode()
def dav(method, path, body, **headers):
    r = urllib.request.Request(base + path, body.encode(), {"Authorization": auth, "Content-Type": "application/xml", **headers}, method=method)
    with urllib.request.urlopen(r, timeout=30) as out: return out.read()
found = X.fromstring(dav("PROPFIND", f"/dav/cal/{urllib.parse.quote(me)}/",
                         '<propfind xmlns="DAV:"><prop><displayname/></prop></propfind>', Depth="1"))
# the first answer is the home itself, which bears the account's name, Hermes too
path = next(r.findtext("{DAV:}href") for r in list(found.iter("{DAV:}response"))[1:] if r.findtext(".//{DAV:}displayname") == "Hermes")
dav("ACL", path, f'<D:acl xmlns:D="DAV:"><D:ace><D:principal><D:href>/dav/pal/{owner}/</D:href></D:principal>'
                 '<D:grant><D:privilege><D:read/></D:privilege><D:privilege><D:write/></D:privilege></D:grant></D:ace></D:acl>')
print("Tasks: list Hermes shared with", owner)
"""

def group(env):
    """With DIRECTORY=private people only find those of their groups: a group of the two, without an
    address, lets the owner share with Hermes from the apps (and gives both a `hermes` folder)."""
    seed = __import__("seed-lldap")
    token = seed.http("/auth/simple/login", {"username": "admin", "password": env["LLDAP_ADMIN_PASSWORD"]})["token"]
    def gql(query, **v):
        r = seed.http("/api/graphql", {"query": query, "variables": v}, token)
        if r.get("errors"): raise RuntimeError(json.dumps(r["errors"]))
        return r["data"]
    found = {g["displayName"]: g["id"] for g in gql("{ groups { id displayName } }")["groups"]}
    gid = found.get("hermes") or gql('mutation { createGroup(name: "hermes") { id } }')["createGroup"]["id"]
    for uid in ("hermes", env["ADMIN_USER"]):
        mine = gql("query($i: String!) { user(userId: $i) { groups { displayName } } }", i=uid)["user"]["groups"]
        if "hermes" not in {g["displayName"] for g in mine}:
            gql("mutation($u: String!, $g: Int!) { addUserToGroup(userId: $u, groupId: $g) { ok } }", u=uid, g=gid)

def inside(service, code, stdin=None, workdir=()):
    out = subprocess.run(["docker", "compose", "exec", "-T", *workdir, service, "python", "-c", code],
                         cwd=STACK, input=stdin, text=True, check=True, stdout=subprocess.PIPE).stdout
    return out.strip().splitlines()[-1]

def main():
    sys.path.insert(0, os.path.join(STACK, "scripts"))
    env = __import__("seed-lldap").read_env()
    mail, base = env["MAIL_DOMAIN"], env["BASE_DOMAIN"]
    have = dict(l.rstrip("\n").split("=", 1) for l in open(DOTENV) if "=" in l and l[0] != "#")

    def keep(key, make):
        if have.get(key): return
        try: have[key] = make()
        except (subprocess.CalledProcessError, IndexError): return print(f"{key}: failed, see above")
        with open(DOTENV, "w") as f:
            f.writelines(f"{k}={v}\n" for k, v in have.items())
        print(f"{key}: issued")

    keep("KONBI_DRIVE_KEY", lambda: inside("admin-service", DRIVE % mail, workdir=("-w", "/app")))
    keep("KONBI_PHOTOS_KEY", lambda: inside("admin-service", PHOTOS % mail, workdir=("-w", "/app")))
    keep("KONBI_MEMOS_TOKEN", lambda: inside("chat-service", MEMOS, workdir=("-w", "/app"),
                                             stdin=json.dumps({"password": secrets.token_urlsafe(30), "mail": f"hermes@{mail}"})))
    have.update({"KONBI_JMAP_URL": f"https://stalwart.{base}/jmap/session", "KONBI_DRIVE_URL": f"https://files.{base}",
                 "KONBI_PHOTOS_URL": "http://chatto-gate:2283", "KONBI_MEMOS_URL": "http://chatto-gate:5230"})
    with open(DOTENV, "w") as f:
        f.writelines(f"{k}={v}\n" for k, v in have.items())

    for source, target in (("konbi/konbi.py", "konbi/konbi.py"), ("konbi/SKILL.md", "skills/productivity/konbi/SKILL.md")):
        target = os.path.join(HERE, "data", target)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        shutil.copy(os.path.join(HERE, source), target)
    print("konbi tool and skill in place")

    # made as Hermes, through Drive's API: the services that share see the homes read-only
    subprocess.run(["docker", "compose", "exec", "-T", "-u", "hermes", "hermes", "/opt/hermes/.venv/bin/python", "-c",
                    "import sys; sys.path.insert(0, '/opt/data/konbi'); import konbi\n"
                    "if not any(f['name'] == 'partage' for f in konbi.drive('dirs', {'path': '/'})):\n"
                    "    konbi.drive('dirs', {'path': '/partage'}, b'', method='POST')"], cwd=HERE, check=True)
    group(env)
    inside("sftpgo-hooks", SHARE % env["ADMIN_USER"], workdir=("-w", "/app"))
    print(f"Drive: /partage shared with {env['ADMIN_USER']}")
    subprocess.run(["docker", "compose", "exec", "-T", "-u", "hermes", "hermes", "/opt/hermes/.venv/bin/python", "-c",
                    TASKS, f"{env['ADMIN_USER']}@{mail}"], cwd=HERE, check=True)


if __name__ == "__main__":
    main()
