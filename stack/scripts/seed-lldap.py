"""Seed LLDAP for the dev stack: schema (custom attributes), groups, service and test users.
Idempotent. Passwords are set with lldap_set_password inside the container.
Usage: python3 -I scripts/seed-lldap.py   (reads ../.env)"""
import json, os, re, subprocess, sys, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
env = {}
for line in open(os.path.join(HERE, "..", ".env")):
    m = re.match(r"^([A-Z_][A-Z0-9_]*)=([^#\s]*)", line)
    if m: env[m.group(1)] = m.group(2)
URL = "http://127.0.0.1:17170"   # host-only port; ldap.$BASE_DOMAIN is behind Authelia
MAIL = env["MAIL_DOMAIN"]

def http(path, body, token=None):
    h = {"Content-Type": "application/json"}
    if token: h["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(URL + path, data=json.dumps(body).encode(), headers=h)
    return json.load(urllib.request.urlopen(req))

token = http("/auth/simple/login", {"username": "admin", "password": env["LLDAP_ADMIN_PASSWORD"]})["token"]
def gql(query, **variables):
    r = http("/api/graphql", {"query": query, "variables": variables}, token)
    if r.get("errors"): raise RuntimeError(json.dumps(r["errors"]))
    return r["data"]

# 1. schema
schema = gql("{ schema { userSchema { attributes { name } } groupSchema { attributes { name } } } }")["schema"]
user_attrs = {a["name"] for a in schema["userSchema"]["attributes"]}
group_attrs = {a["name"] for a in schema["groupSchema"]["attributes"]}
# LLDAP can't filter on list attributes (konbi/konbi-lldap issue), so aliases use 5 single-value slots.
ALIAS_SLOTS = [f"mailAlias{i}" for i in range(1, 6)]
for name in ALIAS_SLOTS:
    if name.lower() not in {a.lower() for a in user_attrs}:
        gql("mutation($n: String!) { addUserAttribute(name: $n, attributeType: STRING, isList: false, isVisible: true, isEditable: false) { ok } }", n=name)
# Projects (bulwark-projects SPEC, wiki decision 54): a project is a group with these.
for name in ("konbiproject", "projectstatus", "tasksproject", "projectslug", "projectcontacts", "projectfolder"):
    if name not in {a.lower() for a in group_attrs}:
        gql("mutation($n: String!) { addGroupAttribute(name: $n, attributeType: STRING, isList: false, isVisible: true, isEditable: false) { ok } }", n=name)
if "mail" not in {a.lower() for a in group_attrs}:
    gql("mutation { addGroupAttribute(name: \"mail\", attributeType: STRING, isList: false, isVisible: true, isEditable: false) { ok } }")

# 2. groups
groups = {g["displayName"]: g["id"] for g in gql("{ groups { id displayName } }")["groups"]}
# The whole team's group was called "team" until 2026-11-26; rename it in place
# so its members stay.
if "team" in groups and "konbi" not in groups:
    gql("mutation($g: UpdateGroupInput!) { updateGroup(group: $g) { ok } }", g={"id": groups["team"], "displayName": "konbi"})
    groups["konbi"] = groups.pop("team")
for name in ["mail", "files", "konbi"]:
    if name not in groups:
        groups[name] = gql("mutation($n: String!) { createGroup(name: $n) { id } }", n=name)["createGroup"]["id"]
# "konbi" is a mail group with everyone in it: mail to konbi@ reaches every member
gql("mutation($g: UpdateGroupInput!) { updateGroup(group: $g) { ok } }",
    g={"id": groups["konbi"], "insertAttributes": [{"name": "mail", "value": [f"konbi@{MAIL}"]}]})

# 3. users
users = {u["id"] for u in gql("{ users { id } }")["users"]}
SEED = [
    # id, email, display name, aliases, groups, password env key
    # (people's passwords are only set when the account is created; service/test ones every run)
    ("stalwart", f"stalwart@service.{MAIL}", "Stalwart (LDAP lookups)", [], ["lldap_strict_readonly"], "LLDAP_STALWART_BIND_PASSWORD"),
    ("authelia", f"authelia@service.{MAIL}", "Authelia (sign-in)", [], ["lldap_password_manager"], "LLDAP_AUTHELIA_BIND_PASSWORD"),
    ("sftpgo", f"sftpgo@service.{MAIL}", "SFTPGo hooks (lookups)", [], ["lldap_strict_readonly"], "LLDAP_SFTPGO_BIND_PASSWORD"),
    ("konbi-chat", f"chat@service.{MAIL}", "konbi Chat (lookups)", [], ["lldap_strict_readonly"], "LLDAP_CHAT_BIND_PASSWORD"),
    ("alice", f"alice@{MAIL}", "Alice Test", [f"a@{MAIL}", f"contact@{MAIL}"], ["mail", "files", "konbi"], "TEST_USER_PASSWORD"),
    ("bob", f"bob@{MAIL}", "Bob Test", [], ["mail", "konbi"], "TEST_USER_PASSWORD"),
    ("lip", f"lip@{MAIL}", "lip", [], ["mail", "files", "konbi", "lldap_admin"], "LIP_INITIAL_PASSWORD"),
    # Sends Tasks' emails (Vikunja through the sftpgo-hooks relay), logged in like a person.
    ("tasks-mail", f"tasks@{MAIL}", "konbi Tasks", [], ["mail"], "TASKS_MAIL_PASSWORD"),
    # Sorts incoming mail with the local AI (sftpgo-hooks mail_sorter.py): may act for
    # each user in Stalwart (impersonate, granted by scripts/setup-stalwart.sh).
    # Creates and changes project groups (sftpgo-hooks projects.py): LLDAP admin.
    ("konbi-projects", f"projects@service.{MAIL}", "konbi projects", [], ["lldap_admin"], "LLDAP_PROJECTS_PASSWORD"),
    ("mail-sorter", f"sorter@{MAIL}", "konbi mail sorting", [], ["mail"], "MAIL_SORTER_PASSWORD"),
    # Opens a person's mailbox once Authelia has signed them in (the webmail's login page);
    # Stalwart permission `impersonate`, granted by scripts/setup-stalwart.sh.
    ("webmail-signin", f"webmail@{MAIL}", "konbi webmail sign-in", [], ["mail"], "WEBMAIL_SIGN_IN_PASSWORD"),
]
PEOPLE = {"lip"}
for uid, email, name, aliases, member_of, pw_key in SEED:
    created = uid not in users
    if created:
        gql("mutation($u: CreateUserInput!) { createUser(user: $u) { id } }",
            u={"id": uid, "email": email, "displayName": name})
    if aliases:
        assert len(aliases) <= len(ALIAS_SLOTS)
        gql("mutation($u: UpdateUserInput!) { updateUser(user: $u) { ok } }",
            u={"id": uid, "insertAttributes": [{"name": ALIAS_SLOTS[i], "value": [a]} for i, a in enumerate(aliases)]})
    current = {g["displayName"] for g in gql("query($i: String!) { user(userId: $i) { groups { displayName } } }", i=uid)["user"]["groups"]}
    all_groups = {g["displayName"]: g["id"] for g in gql("{ groups { id displayName } }")["groups"]}
    for g in member_of:
        if g not in current:
            gql("mutation($u: String!, $g: Int!) { addUserToGroup(userId: $u, groupId: $g) { ok } }", u=uid, g=all_groups[g])
    if uid in PEOPLE and not created:
        print(f"user {uid}: ok (password left as is)"); continue
    subprocess.run(["docker", "compose", "exec", "-T", "lldap", "/app/lldap_set_password",
                    "--base-url", "http://localhost:17170", "--admin-username", "admin",
                    "--admin-password", env["LLDAP_ADMIN_PASSWORD"], "--username", uid,
                    "--password", env[pw_key]], check=True, cwd=os.path.join(HERE, ".."),
                   stdout=subprocess.DEVNULL)
    print(f"user {uid}: ok")
