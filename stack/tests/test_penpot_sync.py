"""Penpot's accounts from LLDAP (sftpgo-hooks penpot_sync.py), Penpot faked:
  docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" sftpgo-hooks python3 /tests/test_penpot_sync.py"""
import os, sys, unittest
sys.path.insert(0, "/app")
os.environ["TEAM_NAME"] = "konbi"
import penpot_sync as ps


def user(uid, admin=False, mail=None, name=None):
    return {"uid": uid, "mail": mail if mail is not None else f"{uid}@konbi.test", "name": name or uid.title(),
            "groups": ["mail"] + (["lldap_admin"] if admin else [])}


def profile(pid, email, name=None, backend="oidc", blocked=False):
    return {"id": pid, "email": email, "fullname": name or email.split("@")[0].title(), "auth_backend": backend, "is_blocked": blocked}


class Plan(unittest.TestCase):
    def test_people_only(self):
        users = [user("lip", admin=True), user("directory-sync"), user("booking"), user("admin", mail=""),
                 user("konbi-news", mail="news@service.konbi.test"), user("camille")]
        got = ps.plan(users, [], None, {})
        self.assertEqual(got["create"], [("camille@konbi.test", "Camille"), ("lip@konbi.test", "Lip")])

    def test_own_penpot_accounts_left_alone(self):
        got = ps.plan([user("lip", admin=True)], [profile("bot", "claude-bot@konbi.test", backend="penpot")], "t", {})
        self.assertEqual(got["block"], [])
        self.assertNotIn("bot", [j[0] for j in got["join"]])

    def test_left_ldap_blocked_and_leaves(self):
        profiles = [profile("l", "lip@konbi.test"), profile("g", "gone@konbi.test")]
        members = {"l": {"is_owner": True, "is_admin": True}, "g": {"is_owner": False, "is_admin": False}}
        got = ps.plan([user("lip", admin=True)], profiles, "t", members)
        self.assertEqual(got["block"], ["g"]); self.assertEqual(got["leave"], ["g"]); self.assertIsNone(got["owner"])

    def test_back_in_ldap_unblocked(self):
        got = ps.plan([user("hugo")], [profile("h", "hugo@konbi.test", blocked=True)], "t", {})
        self.assertEqual(got["unblock"], ["h"]); self.assertEqual(got["join"], [("h", False)])

    def test_names_follow_ldap(self):
        got = ps.plan([user("ines", name="Inès Laurent")], [profile("i", "ines@konbi.test", name="ines")], "t", {"i": {"is_owner": False, "is_admin": False}})
        self.assertEqual(got["rename"], [("i", "Inès Laurent")]); self.assertEqual(got["join"], [])

    def test_admins_promoted_others_untouched(self):
        profiles = [profile("l", "lip@konbi.test"), profile("c", "camille@konbi.test")]
        members = {"l": {"is_owner": False, "is_admin": False}, "c": {"is_owner": True, "is_admin": True}}
        got = ps.plan([user("lip", admin=True), user("camille")], profiles, "t", members)
        self.assertEqual(got["promote"], ["l"]); self.assertIsNone(got["owner"])

    def test_owner_gone_first_admin_takes_it(self):
        profiles = [profile("b", "bob@konbi.test"), profile("a", "anna@konbi.test")]
        members = {"b": {"is_owner": True, "is_admin": True}, "a": {"is_owner": False, "is_admin": True}}
        got = ps.plan([user("anna", admin=True)], profiles, "t", members)
        self.assertEqual(got["owner"], "a"); self.assertEqual(got["leave"], ["b"])

    def test_no_team_made_without_an_admin(self):
        got = ps.plan([user("camille")], [profile("c", "camille@konbi.test")], None, {})
        self.assertIsNone(got["owner"]); self.assertEqual(got["join"], [])

    def test_address_case(self):
        got = ps.plan([user("lip", mail="Lip@Konbi.test")], [profile("l", "lip@konbi.test", name="Lip")], "t", {"l": {"is_owner": True, "is_admin": True}})
        self.assertEqual(got["create"], []); self.assertEqual(got["rename"], [])


class FakeDb:
    """Penpot's tables as dicts; answers the statements penpot_sync sends."""
    def __init__(self):
        self.profiles = {}; self.teams = {}; self.rels = {}; self.commits = 0; self.signed_out = set()
        self.conn = self

    def commit(self): self.commits += 1

    def add(self, email, name, backend="penpot"):
        pid = f"p{len(self.profiles)}"
        self.profiles[pid] = {"id": pid, "email": email, "fullname": name, "auth_backend": backend, "is_blocked": False}
        self.teams[f"d-{pid}"] = {"name": "Default", "default": True, "features": ["components/v2"]}
        self.rels[(f"d-{pid}", pid)] = {"is_owner": True, "is_admin": True}
        return pid

    def by_email(self, email): return next(p for p in self.profiles.values() if p["email"] == email)

    def rows(self, sql, *a):
        if sql.startswith("update profile set auth_backend"): self.by_email(a[0])["auth_backend"] = "oidc"
        elif sql.startswith("update profile set is_blocked = true"): self.profiles[a[0]]["is_blocked"] = True
        elif sql.startswith("delete from http_session_v2") or sql.startswith("delete from access_token"): self.signed_out.add(a[0])
        elif sql.startswith("update profile set is_blocked = false"): self.profiles[a[0]]["is_blocked"] = False
        elif sql.startswith("update profile set fullname"): self.profiles[a[1]]["fullname"] = a[0]
        elif sql.startswith("delete from team_profile_rel"):
            if not self.rels.get((a[0], a[1]), {}).get("is_owner"): self.rels.pop((a[0], a[1]), None)
        elif sql.startswith("update team_profile_rel set is_owner = false"):
            for (t, _), r in self.rels.items():
                if t == a[0]: r["is_owner"] = False
        elif sql.startswith("update team_profile_rel set is_admin"): self.rels[(a[0], a[1])]["is_admin"] = True
        elif sql.startswith("insert into team_profile_rel"):
            if "is_owner, is_admin, can_edit) values (%s, %s, true" in sql or "do update" in sql:
                self.rels[(a[0], a[1])] = {"is_owner": True, "is_admin": True}
            else:
                self.rels.setdefault((a[0], a[1]), {"is_owner": False, "is_admin": a[2]})
        else: raise AssertionError(f"unexpected SQL {sql}")
        return []

    # Db's readers
    def profiles_(self): return [dict(p) for p in self.profiles.values()]
    def team(self): return next((t for t, v in self.teams.items() if v["name"] == "konbi" and not v["default"]), None)
    def members(self, team): return {p: dict(r) for (t, p), r in self.rels.items() if t == team}
    def make_team(self, owner):
        self.teams["shared"] = {"name": "konbi", "default": False, "features": self.teams[f"d-{owner}"]["features"]}
        self.rels[("shared", owner)] = {"is_owner": True, "is_admin": True}
        return "shared"




class Wired(ps.Db):
    """Db's readers over FakeDb."""
    def __init__(self, fake): self.fake = fake; self.conn = fake
    def rows(self, sql, *a): return self.fake.rows(sql, *a)
    def profiles(self): return self.fake.profiles_()
    def team(self): return self.fake.team()
    def members(self, team): return self.fake.members(team)
    def make_team(self, owner): return self.fake.make_team(owner)


class FakePrepl:
    def __init__(self, db): self.db = db; self.made = []
    def create_profile(self, email, name):
        self.made.append(email); return {"id": self.db.add(email, name), "email": email}


class Round(unittest.TestCase):
    def setUp(self):
        self.fake = FakeDb(); self.db = Wired(self.fake); self.prepl = FakePrepl(self.fake)
        self.bot = self.fake.add("claude-bot@konbi.test", "Claude")
        self.users = [user("lip", admin=True), user("camille"), user("directory-sync")]

    def test_first_round_makes_everyone_and_the_team(self):
        ps.round_once(self.db, self.prepl, self.users)
        self.assertEqual(sorted(self.prepl.made), ["camille@konbi.test", "lip@konbi.test"])
        lip, cam = self.fake.by_email("lip@konbi.test"), self.fake.by_email("camille@konbi.test")
        self.assertEqual((lip["auth_backend"], cam["auth_backend"]), ("oidc", "oidc"))
        self.assertEqual(self.fake.members("shared"), {lip["id"]: {"is_owner": True, "is_admin": True}, cam["id"]: {"is_owner": False, "is_admin": False}})
        self.assertEqual(self.fake.profiles[self.bot]["auth_backend"], "penpot")

    def test_second_round_changes_nothing(self):
        ps.round_once(self.db, self.prepl, self.users)
        before = (repr(self.fake.profiles), repr(self.fake.rels))
        ps.round_once(self.db, self.prepl, self.users)
        self.assertEqual((repr(self.fake.profiles), repr(self.fake.rels)), before)

    def test_someone_removed_then_back(self):
        ps.round_once(self.db, self.prepl, self.users)
        cam = self.fake.by_email("camille@konbi.test")["id"]
        ps.round_once(self.db, self.prepl, self.users[:1])
        self.assertTrue(self.fake.profiles[cam]["is_blocked"]); self.assertNotIn(cam, self.fake.members("shared")); self.assertIn(cam, self.fake.signed_out)
        ps.round_once(self.db, self.prepl, self.users)
        self.assertFalse(self.fake.profiles[cam]["is_blocked"]); self.assertIn(cam, self.fake.members("shared"))
        self.assertEqual(len(self.prepl.made), 2)


if __name__ == "__main__":
    unittest.main(verbosity=1)
