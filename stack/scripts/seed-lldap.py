"""Seed LLDAP: schema (custom attributes), groups, the service accounts and the first
person (.env ADMIN_USER). With TEST_USER_PASSWORD in .env (a test server only), also the
test users alice and bob. Idempotent. Passwords are set with lldap_set_password inside the
container. Usage: python3 -I scripts/seed-lldap.py   (reads ../.env)"""
import json, os, re, subprocess, sys, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
URL = "http://127.0.0.1:17170"   # host-only port; ldap.$BASE_DOMAIN is behind Authelia
# LLDAP can't filter on list attributes (konbi/konbi-lldap issue), so aliases use 5 single-value slots.
ALIAS_SLOTS = [f"mailAlias{i}" for i in range(1, 6)]
# Addresses whose mail goes to the team's shared mailbox, as <TEAM_NAME>@'s own does.
TEAM_ALIASES = ["postmaster", "webmaster", "info"]

def team_name(env):
    """TEAM_NAME: everyone's group and shared address. An .env without it is a konbi install."""
    team = env.get("TEAM_NAME") or "konbi"
    if not re.fullmatch(r"[a-z][a-z0-9-]{1,31}", team) or team in {"mail", "files", "admin", "changeme", "stalwart", "authelia", "sftpgo",
                                                                   "webmail-signin", "directory-sync", "group-albums", "mailer", "mail-admin", "import-writer", "backup-reader", "booking", *TEAM_ALIASES}:
        sys.exit(f"TEAM_NAME in .env: a name of your own, lower-case letters, digits and - (not {team})")
    return team

def read_env():
    env = {}
    for line in open(os.path.join(HERE, "..", ".env")):
        m = re.match(r'^([A-Z_][A-Z0-9_]*)=(?:"([^"]*)"|([^#\s]*))', line)
        if m: env[m.group(1)] = m.group(2) if m.group(2) is not None else m.group(3)
    return env

def accounts(env):
    """(id, email, display name, aliases, groups, password env key, keep the password) of
    every account to have. Service and test passwords are set on every run; a person's only
    when the account is made."""
    mail = env["MAIL_DOMAIN"]
    team = team_name(env)
    brand = env.get("BRAND_NAME") or "konbi"
    services = [
        ("stalwart", f"stalwart@service.{mail}", "Stalwart (LDAP lookups)", [], ["lldap_strict_readonly"], "LLDAP_STALWART_BIND_PASSWORD", False),
        ("authelia", f"authelia@service.{mail}", "Authelia (sign-in)", [], ["lldap_password_manager"], "LLDAP_AUTHELIA_BIND_PASSWORD", False),
        ("sftpgo", f"sftpgo@service.{mail}", "SFTPGo hooks (lookups)", [], ["lldap_strict_readonly"], "LLDAP_SFTPGO_BIND_PASSWORD", False),
        # SECU's Vault (vault-service): who is in the team; reads only.
        ("konbi-vault", f"vault@service.{mail}", f"{brand} Vault (lookups)", [], ["lldap_strict_readonly"], "LLDAP_VAULT_PASSWORD", False),
        # SECU's VPN (wg-portal, vpn-service): who may have devices; reads only.
        ("konbi-vpn", f"vpn@service.{mail}", f"{brand} VPN (lookups)", [], ["lldap_strict_readonly"], "LLDAP_VPN_PASSWORD", False),
        # SECU's backups (backup-service): who is in the team and who administers; reads only.
        ("konbi-backups", f"backups@service.{mail}", f"{brand} Backups (lookups)", [], ["lldap_strict_readonly"], "LLDAP_BACKUP_PASSWORD", False),
        # NEWS (news-service): who has news; reads only.
        ("konbi-chat", f"chat@service.{mail}", f"{brand} Chat (lookups)", [], ["lldap_strict_readonly"], "LLDAP_CHAT_BIND_PASSWORD", False),
        # Appointments (booking-service): who may take them; reads only.
        ("konbi-booking", f"booking@service.{mail}", f"{brand} Appointments (lookups)", [], ["lldap_strict_readonly"], "LLDAP_BOOKING_PASSWORD", False),
        # With `impersonate`: asks when a person is busy and writes appointments in their calendar.
        ("booking", f"booking@{mail}", f"{brand} appointments", [], ["mail"], "BOOKING_MAIL_PASSWORD", False),
        ("konbi-news", f"news@service.{mail}", f"{brand} News (lookups)", [], ["lldap_strict_readonly"], "LLDAP_NEWS_PASSWORD", False),
        # With Stalwart's `impersonate` (setup-stalwart.sh), backup-service reads each person's mail,
        # contacts and calendars to put them in their own backup. Its mailbox stays empty.
        ("backup-reader", f"backup-reader@{mail}", f"{brand} backup reader", [], ["mail"], "BACKUP_MAIL_PASSWORD", False),
        # Mail import (import-service): who has a mailbox; reads only.
        ("konbi-import", f"import@service.{mail}", f"{brand} Mail import (lookups)", [], ["lldap_strict_readonly"], "LLDAP_IMPORT_PASSWORD", False),
        # With Stalwart's `impersonate`, import-service puts a person's imported mail in their mailbox.
        ("import-writer", f"import-writer@{mail}", f"{brand} mail import", [], ["mail"], "IMPORT_MAIL_PASSWORD", False),
        # Opens a person's mailbox once Authelia has signed them in (the webmail's login page);
        # Stalwart permission `impersonate`, granted by scripts/setup-stalwart.sh.
        ("webmail-signin", f"webmail@{mail}", f"{brand} webmail sign-in", [], ["mail"], "WEBMAIL_SIGN_IN_PASSWORD", False),
        # Writes the team address book (scripts/sync-directory.py), which takes a member of the team.
        ("directory-sync", f"directory-sync@{mail}", f"{brand} directory sync", [], ["mail", team], "DIRECTORY_SYNC_PASSWORD", False),
        # Home > Administration > Mail server (admin-service, admin_mail.py): the mail server's settings,
        # with the sys* permissions scripts/setup-stalwart.sh grants. Its mailbox stays empty.
        ("mail-admin", f"mail-admin@{mail}", f"{brand} mail server settings", [], ["mail"], "MAIL_ADMIN_PASSWORD", False),
        # Sends the password-reset mail (admin-service) as no-reply@; reads and writes no mailbox.
        ("mailer", f"no-reply@{mail}", f"{brand} (no reply)", [], ["mail"], "MAILER_PASSWORD", False),
    ]
    tests = [
        ("alice", f"alice@{mail}", "Alice Test", [f"a@{mail}", f"contact@{mail}"], ["mail", "files", team], "TEST_USER_PASSWORD", False),
        ("bob", f"bob@{mail}", "Bob Test", [], ["mail", team], "TEST_USER_PASSWORD", False),
    ] if env.get("TEST_USER_PASSWORD") else []
    admin = env.get("ADMIN_USER", "")
    taken = {"admin", "changeme", team, *TEAM_ALIASES, *(a[0] for a in services + tests)}
    if not re.fullmatch(r"[a-z][a-z0-9._-]*", admin) or admin in taken:
        sys.exit(f"ADMIN_USER in .env: a username of your own, in lower case (not {admin or 'empty'})")
    first = (admin, f"{admin}@{mail}", admin, [], ["mail", "files", team, "lldap_admin"], "ADMIN_INITIAL_PASSWORD", True)
    return services + tests + [first]

def http(path, body, token=None):
    h = {"Content-Type": "application/json"}
    if token: h["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(URL + path, data=json.dumps(body).encode(), headers=h)
    return json.load(urllib.request.urlopen(req))

def main():
    env = read_env()
    seed, mail = accounts(env), env["MAIL_DOMAIN"]
    token = http("/auth/simple/login", {"username": "admin", "password": env["LLDAP_ADMIN_PASSWORD"]})["token"]
    def gql(query, **variables):
        r = http("/api/graphql", {"query": query, "variables": variables}, token)
        if r.get("errors"): raise RuntimeError(json.dumps(r["errors"]))
        return r["data"]

    # 1. schema
    schema = gql("{ schema { userSchema { attributes { name } } groupSchema { attributes { name } } } }")["schema"]
    user_attrs = {a["name"] for a in schema["userSchema"]["attributes"]}
    group_attrs = {a["name"] for a in schema["groupSchema"]["attributes"]}
    for name in ALIAS_SLOTS:
        if name.lower() not in {a.lower() for a in user_attrs}:
            gql("mutation($n: String!) { addUserAttribute(name: $n, attributeType: STRING, isList: false, isVisible: true, isEditable: false) { ok } }", n=name)
    for name in ["mail", *ALIAS_SLOTS]:
        if name.lower() not in {a.lower() for a in group_attrs}:
            gql("mutation($n: String!) { addGroupAttribute(name: $n, attributeType: STRING, isList: false, isVisible: true, isEditable: false) { ok } }", n=name)

    # 2. groups
    groups = {g["displayName"]: g["id"] for g in gql("{ groups { id displayName } }")["groups"]}
    team = team_name(env)
    for name in ["mail", "files", team]:
        if name not in groups:
            groups[name] = gql("mutation($n: String!) { createGroup(name: $n) { id } }", n=name)["createGroup"]["id"]
    # the team is a mail group with everyone in it: mail to <team>@ reaches every member
    gql("mutation($g: UpdateGroupInput!) { updateGroup(group: $g) { ok } }",
        g={"id": groups[team], "insertAttributes": [{"name": "mail", "value": [f"{team}@{mail}"]}]})
    # Its other addresses, only while it has none: what an administrator sets afterwards stays.
    group = next(g for g in gql("{ groups { id attributes { name value } } }")["groups"] if g["id"] == groups[team])
    if not any(a["name"].lower().startswith("mailalias") and a["value"] for a in group["attributes"]):
        gql("mutation($g: UpdateGroupInput!) { updateGroup(group: $g) { ok } }", g={"id": groups[team],
            "insertAttributes": [{"name": ALIAS_SLOTS[i], "value": [f"{name}@{mail}"]} for i, name in enumerate(TEAM_ALIASES)]})
        print(f"{team}: also " + ", ".join(f"{name}@{mail}" for name in TEAM_ALIASES))

    # 3. users
    users = {u["id"] for u in gql("{ users { id } }")["users"]}
    for uid, email, name, aliases, member_of, pw_key, keep in seed:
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
        if keep and not created:
            print(f"user {uid}: ok (password left as is)"); continue
        subprocess.run(["docker", "compose", "exec", "-T", "lldap", "/app/lldap_set_password",
                        "--base-url", "http://localhost:17170", "--admin-username", "admin",
                        "--admin-password", env["LLDAP_ADMIN_PASSWORD"], "--username", uid,
                        "--password", env[pw_key]], check=True, cwd=os.path.join(HERE, ".."),
                       stdout=subprocess.DEVNULL)
        print(f"user {uid}: ok")

if __name__ == "__main__":
    main()
