"""Penpot's accounts come from LLDAP (stack README "Penpot", wiki decision 281).

Every minute, while Penpot is on (compose profile penpot):
- each person in LLDAP has a Penpot account, made ahead of their first sign-in so that the others
  can find them in a team; their name follows LLDAP's;
- they are all members of one shared team, named after the server's team (TEAM_NAME); LLDAP's
  administrators (lldap_admin) are its administrators and one of them owns it;
- someone no longer in LLDAP is blocked in Penpot, signed out (sessions and access keys deleted)
  and leaves the shared team; their files stay. Back in LLDAP, they are unblocked.

A person: an LLDAP account with an address that isn't a service account (the Admin service's
list, appointments' mailbox, addresses at service.<domain>). Only accounts that sign in with
konbi's account (auth_backend oidc) are managed: Penpot accounts of its own, such as Claude's,
are left alone.

Accounts are made through Penpot's PREPL (manage.py's commands, as Penpot makes them: their
drafts team and project), which listens on the back's localhost only: this service shares the
back's network (compose network_mode). The rest is Penpot's database, with the shapes Penpot
gives them (a team copies the feature list of the owner's own team).
Once by hand: docker compose run --rm penpot-sync python3 /app/penpot_sync.py --once
"""
import json, os, secrets, socket, sys, time, uuid

TEAM = os.environ.get("TEAM_NAME") or "konbi"
SECONDS = int(os.environ.get("PENPOT_SYNC_SECONDS", "60"))
PREPL = (os.environ.get("PENPOT_PREPL_HOST", "127.0.0.1"), int(os.environ.get("PENPOT_PREPL_PORT", "6063")))
ADMIN_GROUP = "lldap_admin"
# admin_service.SERVICE_ACCOUNTS, and appointments' mailbox.
SERVICE = {"admin", "stalwart", "authelia", "sftpgo", "webmail-signin", "directory-sync", "group-albums",
           "mailer", "konbi-backups", "backup-reader", "booking"}


def is_person(user):
    mail = (user.get("mail") or "").lower()
    return bool(mail) and user["uid"] not in SERVICE and not mail.split("@")[-1].startswith("service.")


def plan(users, profiles, team, members):
    """What one round changes.

    users: LLDAP accounts, {uid, mail, name, groups}. profiles: Penpot's, {id, email, fullname,
    auth_backend, is_blocked}, deleted ones left out. team: the shared team's id or None.
    members: {profile_id: {is_owner, is_admin}} of that team.
    Returns a dict of lists: create [(email, name)], rename [(id, name)], block [id], unblock [id],
    join [(id, is_admin)], leave [id], promote [id], and owner: the id to own the team or None."""
    people = {u["mail"].lower(): u for u in users if is_person(u)}
    by_email = {p["email"].lower(): p for p in profiles}
    out = {"create": [], "rename": [], "block": [], "unblock": [], "join": [], "leave": [], "promote": [], "owner": None}
    wanted = {}                                     # profile id -> is an LLDAP administrator
    for mail, u in sorted(people.items()):
        name = u.get("name") or u["uid"]
        p = by_email.get(mail)
        if p is None:
            out["create"].append((mail, name)); continue
        if p["auth_backend"] != "oidc": continue    # a Penpot account of its own: not ours
        if p["is_blocked"]: out["unblock"].append(p["id"])
        if p["fullname"] != name: out["rename"].append((p["id"], name))
        wanted[p["id"]] = ADMIN_GROUP in u.get("groups", ())
    for p in profiles:
        if p["auth_backend"] == "oidc" and p["email"].lower() not in people:
            if not p["is_blocked"]: out["block"].append(p["id"])
            if p["id"] in members: out["leave"].append(p["id"])
    # No team yet: made when there is an administrator to own it, everyone else then joins.
    for pid, admin in wanted.items():
        if pid not in members: out["join"].append((pid, admin))
        elif admin and not members[pid]["is_admin"]: out["promote"].append(pid)
    owners = [pid for pid, m in members.items() if m["is_owner"] and pid in wanted]
    if not owners:
        admins = sorted(pid for pid, admin in wanted.items() if admin)
        out["owner"] = admins[0] if admins else None
    if team is None and out["owner"] is None: out["join"] = out["promote"] = []
    return out


class Prepl:
    """Penpot's PREPL, as manage.py speaks it: a line of JSON out, lines of JSON back."""
    def __init__(self, address=PREPL): self.address = address

    def call(self, cmd, **params):
        with socket.create_connection(self.address, timeout=30) as s:
            f = s.makefile(mode="rw")
            f.write(json.dumps({"cmd": cmd, "params": params}) + "\n"); f.flush()
            while True:
                line = f.readline()
                if not line: raise RuntimeError("PREPL closed")
                answer = json.loads(line)
                if answer.get("tag") == "ret":
                    if answer.get("err"): raise RuntimeError(f"PREPL {cmd}: {answer['err'].get('hint') or answer['err']}")
                    return answer.get("val")

    def create_profile(self, email, name):
        # Penpot's passwords are off: a random one nobody knows.
        return self.call("create-profile", email=email, fullname=name, password=secrets.token_urlsafe(32))


class Db:
    """Penpot's database."""
    def __init__(self, conn): self.conn = conn

    @classmethod
    def connect(cls):
        import psycopg
        return cls(psycopg.connect(host=os.environ.get("PENPOT_DB_HOST", "penpot-db"), dbname="penpot", user="penpot",
                                   password=os.environ["PENPOT_DB_PASSWORD"], autocommit=False, connect_timeout=10))

    def rows(self, sql, *args):
        with self.conn.cursor() as c:
            c.execute(sql, args)
            return c.fetchall() if c.description else []

    def profiles(self):
        return [{"id": str(i), "email": e, "fullname": n, "auth_backend": b, "is_blocked": bool(k)}
                for i, e, n, b, k in self.rows("select id, email, fullname, auth_backend, is_blocked from profile where deleted_at is null")]

    def team(self):
        found = self.rows("select id from team where name = %s and not is_default and deleted_at is null order by created_at limit 1", TEAM)
        return str(found[0][0]) if found else None

    def members(self, team):
        return {str(p): {"is_owner": bool(o), "is_admin": bool(a)}
                for p, o, a in self.rows("select profile_id, is_owner, is_admin from team_profile_rel where team_id = %s", team)}

    def make_team(self, owner):
        """A team as Penpot's create-team makes it: its features those of the owner's drafts team,
        a default project Drafts, the owner owning both."""
        team, project = str(uuid.uuid4()), str(uuid.uuid4())
        self.rows("insert into team (id, name, is_default, features) select %s, %s, false, t.features "
                  "from profile p join team t on t.id = p.default_team_id where p.id = %s", team, TEAM, owner)
        self.rows("insert into team_profile_rel (team_id, profile_id, is_owner, is_admin, can_edit) values (%s, %s, true, true, true)", team, owner)
        self.rows("insert into project (id, team_id, name, is_default) values (%s, %s, 'Drafts', true)", project, team)
        self.rows("insert into project_profile_rel (project_id, profile_id, is_owner, is_admin, can_edit) values (%s, %s, true, true, true)", project, owner)
        return team


def apply(changes, db, prepl, team, log=print):
    for email, name in changes["create"]:
        made = prepl.create_profile(email, name)
        # Signs in with konbi's account: Penpot refuses another way in for an account of its own.
        db.rows("update profile set auth_backend = 'oidc' where email = %s and deleted_at is null", email)
        log(f"penpot: account made for {email}" + (f" ({made.get('id')})" if isinstance(made, dict) else ""))
    for pid in changes["block"]:
        # Penpot checks this at sign-in only: their sessions and keys go too.
        db.rows("update profile set is_blocked = true where id = %s", pid)
        db.rows("delete from http_session_v2 where profile_id = %s", pid)
        db.rows("delete from access_token where profile_id = %s", pid)
        log(f"penpot: {pid} blocked (not in LLDAP), signed out")
    for pid in changes["unblock"]:
        db.rows("update profile set is_blocked = false where id = %s", pid); log(f"penpot: {pid} unblocked")
    for pid, name in changes["rename"]:
        db.rows("update profile set fullname = %s where id = %s", name, pid)
    if team is None and changes["owner"]:
        team = db.make_team(changes["owner"]); log(f"penpot: shared team {TEAM} made")
        changes = {**changes, "join": [j for j in changes["join"] if j[0] != changes["owner"]], "owner": None}
    if team is None: return
    for pid in changes["leave"]:
        db.rows("delete from team_profile_rel where team_id = %s and profile_id = %s and not is_owner", team, pid)
    for pid, admin in changes["join"]:
        db.rows("insert into team_profile_rel (team_id, profile_id, is_owner, is_admin, can_edit) values (%s, %s, false, %s, true) "
                "on conflict (team_id, profile_id) do nothing", team, pid, admin)
    for pid in changes["promote"]:
        db.rows("update team_profile_rel set is_admin = true, can_edit = true where team_id = %s and profile_id = %s", team, pid)
    if changes["owner"]:
        db.rows("update team_profile_rel set is_owner = false where team_id = %s and is_owner", team)
        db.rows("insert into team_profile_rel (team_id, profile_id, is_owner, is_admin, can_edit) values (%s, %s, true, true, true) "
                "on conflict (team_id, profile_id) do update set is_owner = true, is_admin = true, can_edit = true", team, changes["owner"])
        log(f"penpot: shared team {TEAM} owned by {changes['owner']}")
    if changes["join"] or changes["leave"]:
        log(f"penpot: shared team {TEAM}: {len(changes['join'])} joined, {len(changes['leave'])} left")


def ldap_users():
    """LLDAP's accounts, read with the hooks' read-only account."""
    from ldap3 import Server, Connection, SUBTREE
    base = os.environ["LDAP_BASE_DN"]
    with Connection(Server(os.environ.get("LDAP_URL", "ldap://lldap:3890")), os.environ["LDAP_BIND_DN"],
                    os.environ["LDAP_BIND_PASSWORD"], auto_bind=True, receive_timeout=20) as c:
        c.search(f"ou=people,{base}", "(objectClass=person)", SUBTREE, attributes=["uid", "mail", "cn", "memberOf"])
        users = []
        for e in c.entries:
            a = e.entry_attributes_as_dict
            groups = [g.split(",")[0].split("=", 1)[-1] for g in a.get("memberOf", [])]
            users.append({"uid": (a.get("uid") or [""])[0], "mail": (a.get("mail") or [""])[0],
                          "name": (a.get("cn") or [""])[0], "groups": groups})
    # An empty answer would block everyone: never trust one.
    if not any(is_person(u) for u in users): raise RuntimeError("LLDAP lists nobody")
    return users


def round_once(db, prepl, users):
    team = db.team()
    changes = plan(users, db.profiles(), team, db.members(team) if team else {})
    if changes["create"]:
        # The new accounts first, then the rest as if they had been there (in the same round).
        apply({**changes, **{k: [] for k in ("rename", "block", "unblock", "join", "leave", "promote")}, "owner": None}, db, prepl, team)
        db.conn.commit()
        changes = plan(users, db.profiles(), team, db.members(team) if team else {})
    apply(changes, db, prepl, team)
    db.conn.commit()


def main():
    once = "--once" in sys.argv
    while True:
        try:
            db = Db.connect()
            try: round_once(db, Prepl(), ldap_users())
            finally: db.conn.close()
            if once: return 0
        except Exception as e:
            print(f"penpot: {type(e).__name__}: {str(e)[:300]}", flush=True)
            if once: return 1
        time.sleep(SECONDS)


if __name__ == "__main__":
    sys.exit(main())
