"""Unit tests of Chat's account service (chat-service), against a stand-in for Chatto and the
directory; no stack needed beyond the image:
  docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" chat-service python3 /tests/test_chat.py"""
import hashlib, hmac, json, os, sys, tempfile, threading, time, unittest, urllib.error, urllib.request
from http.server import ThreadingHTTPServer
from unittest import mock
sys.path.insert(0, "/app")
import accounts, chatto, directory, project_rooms, server

# As Authelia 4.39 exports it.
EXPORT = """# yaml-language-server: $schema=https://www.authelia.com/schemas/v4.40/json-schema/export.identifiers.json

identifiers:
    - service: openid
      sector_id: ""
      username: alice
      identifier: 11111111-1111-4111-8111-111111111111
    - service: openid
      sector_id: example.com
      username: alice
      identifier: 22222222-2222-4222-8222-222222222222
    - service: other
      sector_id: ""
      username: carol
      identifier: 33333333-3333-4333-8333-333333333333
    - service: openid
      sector_id: ""
      username: "123"
      identifier: 44444444-4444-4444-8444-444444444444
"""

def person(uid, who="w1", member=True, admin=False, name=None):
    return directory.Person(uid, f"{uid}@konbi.test", name or uid.title(), who, member, admin)

class Chatto:
    """What the service asks of Chatto, in memory."""
    def __init__(self):
        self.users, self.calls, self.links, self.tokens, self.slow = {}, [], {}, {}, {}
        self.count = 0
        self.permissions, self.refuse_defaults = [], False

    def operator(self, method, body):
        self.calls.append((method, body))
        user = self.users.get(body.get("userId"))
        if method == "CreateUser":
            assert not self.find_user(body["login"]), "login taken"
            mail = body.get("verifiedEmail")
            if mail and any(u.get("mail") == mail for u in self.users.values()):     # as Chatto 0.6.0 answers
                raise chatto.Error("operator CreateUser: 409 already_exists email address is already verified by another account", code="already_exists")
            self.count += 1; uid = f"U{self.count}"
            self.users[uid] = {"id": uid, "login": body["login"], "displayName": body["displayName"],
                               "password": body["password"], "mail": mail, "active": True}
            return {"member": {"user": self.users[uid]}}
        if not user: raise chatto.Error(f"operator {method}", code="not_found")
        if method == "SetUserPassword": user["password"] = body["password"]
        if method == "GetUser": return {"member": {"user": user}}
        if method == "UpdateUser":
            if "login" in body: assert self.find_user(body["login"]) in (None, user), "login taken"
            user.update({k: v for k, v in body.items() if k != "userId"})
        if method == "ListUserExternalIdentities":
            return {"identities": [{"subjectHash": s} for s, who in self.links.items() if who == user["id"]]}
        if method == "UnlinkUserExternalIdentity": del self.links[body["subjectHash"]]
        if method == "LinkUserExternalIdentity":
            assert self.links.get(body["subject"], user["id"]) == user["id"], "belongs to another account"
            self.links[body["subject"]] = user["id"]
        return {}

    def find_user(self, login):
        return next((u for u in self.users.values() if u["login"] == login), None)

    def exists(self, user_id):
        return user_id in self.users

    def get_user(self, user_id):
        return self.users.get(user_id)

    def api(self, path, body, token=None):
        if path == "/auth/login":
            time.sleep(self.slow.get(body["login"], 0))
            u = self.find_user(body["login"])
            if not u or not u["active"] or u["password"] != body["password"]: return 401, {}
            t = f"T{len(self.tokens)}"; self.tokens[t] = u["id"]
            return 200, {"token": t, "refreshToken": "R" + t, "expiresIn": 3600}
        if path == "/oauth/token": return 400, {}
        if path.endswith("GetViewer"):
            return (200, {}) if self.users.get(self.tokens.get(token), {}).get("active") else (401, {})
        if path.endswith("SetRolePermission"):
            if self.refuse_defaults: return 403, {"message": "no"}
            self.permissions.append((body["roleName"], body["permission"], body["decision"], body["scope"]["kind"]))
        if path.endswith("SetUserDeactivated"):
            self.users[body["userId"]]["active"] = not body["deactivated"]
        return 200, {}

class Service(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory(); self.addCleanup(self.dir.cleanup)
        self.chatto = Chatto(); self.people = {"alice": person("alice"), "bob": person("bob")}
        patches = [mock.patch.object(accounts, "STATE", os.path.join(self.dir.name, "chat.json")),
                   mock.patch.object(accounts, "SUBJECTS", self.dir.name), mock.patch.object(accounts, "PROVIDER", "authelia"),
                   mock.patch.object(accounts, "log", lambda text: None),
                   mock.patch.object(directory, "lookup", lambda uid: self.people.get(uid)),
                   mock.patch.object(directory, "members", lambda: {u: p for u, p in self.people.items() if p.member})]
        patches += [mock.patch.object(chatto, name, getattr(self.chatto, name)) for name in ("operator", "find_user", "exists", "get_user", "api")]
        for p in patches: p.start(); self.addCleanup(p.stop)
        accounts._tickets.clear()

    def user(self, uid): return self.chatto.users[accounts.record(uid)["id"]]
    def refused(self, call, status):
        with self.assertRaises(chatto.Error) as e: call()
        self.assertEqual(e.exception.status, status)
    def identifiers(self, uid, subject):
        with open(os.path.join(self.dir.name, "identifiers.yml"), "w") as f:
            f.write(f'    - service: openid\n      sector_id: ""\n      username: {uid}\n      identifier: {subject}\n')

    def test_accounts_in_advance_with_roles_names_and_links(self):
        self.people["alice"] = person("alice", admin=True)
        self.identifiers("alice", "sub-a")
        accounts.sync_once()
        # The service's own account too: it sets what everyone may do.
        self.assertEqual({u["login"] for u in self.chatto.users.values()}, {"alice", "bob", "konbi-service"})
        self.assertTrue(accounts.record("alice")["admin"])
        self.assertEqual(self.chatto.links, {"sub-a": accounts.record("alice")["id"]})
        with open(os.path.join(self.dir.name, "members")) as f: self.assertEqual(f.read(), "alice,bob")
        self.people["alice"] = person("alice", name="Alice Martin"); accounts.sync_once()
        self.assertEqual((self.user("alice")["displayName"], accounts.record("alice")["admin"]), ("Alice Martin", False))
        self.assertEqual(sum(m == "CreateUser" for m, _ in self.chatto.calls), 3)

    def test_a_renamed_account_gets_its_username_back(self):
        token = accounts.issue_api("alice"); rec = accounts.record("alice")
        self.user("alice")["login"] = "someone-else"
        accounts.sync_once()
        self.assertEqual((self.user("alice")["login"], accounts.record("alice")["id"]), ("alice", rec["id"]))
        # Also when the token ends first: the same account, no new one.
        self.user("alice")["login"] = "again"; made = len(self.chatto.users)
        rec = accounts.record("alice"); rec.pop("token"); rec.pop("refresh"); accounts.put("alice", rec)
        self.assertNotEqual(accounts.issue_api("alice"), token)
        self.assertEqual((self.user("alice")["login"], len(self.chatto.users)), ("alice", made))

    def test_taking_a_colleagues_username_gives_nothing(self):
        accounts.issue_api("alice"); mine = accounts.record("alice")["id"]
        for name in ("carol", accounts.SERVICE):          # before they have an account
            self.chatto.users[mine]["login"] = name
            if name == "carol":
                self.people["carol"] = person("carol"); accounts.issue_api("carol")
                self.assertNotEqual(accounts.record("carol")["id"], mine)
                self.assertEqual(self.user("carol")["login"], "carol")
            else:
                accounts._service_token()
                self.assertNotEqual(accounts.record(name)["id"], mine)
            self.assertNotIn(self.chatto.users[mine]["login"], ("carol", accounts.SERVICE))
        accounts.sync_once()
        self.assertEqual((self.chatto.users[mine]["login"], accounts.record("alice")["id"]), ("alice", mine))

    def test_two_people_who_swapped_usernames_get_them_back(self):
        accounts.sync_once(); a, b = self.user("alice"), self.user("bob")
        a["login"], b["login"] = "bob", "alice"
        accounts.sync_once()
        self.assertEqual((a["login"], b["login"]), ("alice", "bob"))

    def test_leaving_closes_everything_and_coming_back_opens_the_same_account(self):
        token = accounts.issue_api("bob"); key = accounts.issue_tickets_key("bob"); ticket = accounts.new_ticket(key)
        before = accounts.record("bob")
        self.people["bob"] = person("bob", member=False); accounts.sync_once()
        self.assertFalse(self.user("bob")["active"])
        self.assertNotIn("token", accounts.record("bob"))
        self.refused(lambda: accounts.new_ticket(key), 401)
        self.refused(lambda: accounts.redeem(ticket), 401)
        self.refused(lambda: accounts.issue_api("bob"), 403)
        self.people["bob"] = person("bob")
        self.assertNotEqual(accounts.issue_api("bob"), token)
        self.assertEqual((accounts.record("bob")["id"], accounts.record("bob")["password"]), (before["id"], before["password"]))

    def test_everyone_may_create_rooms_set_once_and_tried_again_when_refused(self):
        self.chatto.refuse_defaults = True
        accounts.sync_once()
        self.assertEqual(self.chatto.permissions, [])
        self.assertTrue(self.chatto.users)                      # the accounts are made all the same
        self.chatto.refuse_defaults = False
        accounts.sync_once(); accounts.sync_once()
        self.assertEqual(self.chatto.permissions, [("everyone", "room.create", "PERMISSION_DECISION_ALLOW", "PERMISSION_SCOPE_KIND_SERVER")])

    def test_an_empty_directory_changes_nothing(self):
        accounts.sync_once(); self.people.clear(); accounts.sync_once()
        self.assertTrue(self.user("bob")["active"])

    def test_a_username_given_to_someone_else_gets_a_new_account(self):
        self.identifiers("bob", "sub-b"); accounts.sync_once()
        old = accounts.record("bob")["id"]; key = accounts.issue_tickets_key("bob")
        self.people["bob"] = person("bob", who="w2"); accounts.sync_once()
        new = accounts.record("bob")["id"]
        self.assertNotEqual(new, old)
        self.assertFalse(self.chatto.users[old]["active"])
        self.assertRegex(self.chatto.users[old]["login"], r"^bob-left-[0-9a-f]{8}$")
        self.assertEqual(self.chatto.links, {"sub-b": new})
        self.assertIsNone(self.chatto.users[new]["mail"])                              # the earlier account keeps it
        self.assertEqual(accounts.read()["retired"][0]["id"], old)
        self.refused(lambda: accounts.new_ticket(key), 401)

    def test_a_deleted_account_is_made_again(self):
        accounts.sync_once(); old = accounts.record("bob")["id"]; del self.chatto.users[old]
        self.people["bob"] = person("bob", who="w2")
        accounts.issue_api("bob")
        self.assertNotEqual(accounts.record("bob")["id"], old)

    def test_a_changed_password_is_set_again(self):
        accounts.issue_api("bob"); self.user("bob")["password"] = "set by an admin"
        rec = accounts.record("bob"); rec.pop("token"); rec.pop("refresh"); accounts.put("bob", rec)
        self.assertIn(accounts.issue_api("bob"), self.chatto.tokens)
        self.assertEqual(self.user("bob")["password"], accounts.record("bob")["password"])

    def test_tickets_work_once_and_are_limited(self):
        key = accounts.issue_tickets_key("alice")
        ticket = accounts.new_ticket(key)
        self.assertIn(accounts.redeem(ticket), self.chatto.tokens)
        self.refused(lambda: accounts.redeem(ticket), 401)
        for _ in range(accounts.MAX_TICKETS): accounts.new_ticket(key)
        self.refused(lambda: accounts.new_ticket(key), 429)
        newer = accounts.issue_tickets_key("alice")
        self.refused(lambda: accounts.new_ticket(key), 401); self.assertNotEqual(newer, key)

    def test_the_service_account_is_nobody_s(self):
        self.refused(lambda: accounts.issue_api(accounts.SERVICE), 403)

    def test_a_slow_answer_for_one_person_delays_nobody_else(self):
        accounts.sync_once(); self.chatto.slow["bob"] = 1.0
        slow = threading.Thread(target=accounts.issue_api, args=("bob",)); slow.start(); time.sleep(0.2)
        started = time.time(); key = accounts.issue_tickets_key("alice"); accounts.redeem(accounts.new_ticket(key))
        self.assertLess(time.time() - started, 0.5)
        slow.join()

    def test_colleagues_addresses_need_a_key(self):
        key = accounts.issue_tickets_key("alice")
        self.people["carol"] = person("carol", member=False)
        got = accounts.people(key)
        self.assertEqual(sorted(got), ["alice", "bob"])
        self.assertEqual(got["bob"], self.people["bob"].mail)
        self.refused(lambda: accounts.people("wrong"), 401)

class Subjects(unittest.TestCase):
    def test_only_public_openid_identifiers(self):
        self.assertEqual(accounts.parse_subjects(EXPORT), {"alice": "11111111-1111-4111-8111-111111111111",
                                                           "123": "44444444-4444-4444-8444-444444444444"})
        self.assertEqual(accounts.parse_subjects(""), {})
    def test_member_list_leaves_out_what_could_split_it(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(accounts, "SUBJECTS", d):
            self.assertEqual(accounts.subjects(), {})
            accounts.share_members({"bob", "alice", "a,b", "x y", "j.doe@x"})
            with open(os.path.join(d, "members")) as f: self.assertEqual(f.read(), "alice,bob,j.doe@x")
    def test_a_refused_link_is_tried_again(self):
        rec = {"id": "U1"}
        def refuse(*a): raise chatto.Error("already_exists")
        with mock.patch.object(chatto, "operator", refuse), self.assertRaises(chatto.Error):
            accounts.link("alice", rec, "s1")
        self.assertNotIn("subject", rec)

class Directory(unittest.TestCase):
    def test_a_person_from_the_directory(self):
        p = directory.person({"uid": ["Alice"], "mail": ["alice@konbi.test"], "entryUUID": ["u-1"],
                              "memberOf": ["cn=Konbi,ou=groups,dc=x", "cn=lldap_admin,ou=groups,dc=x"]})
        self.assertEqual((p.uid, p.name, p.who, p.member, p.admin), ("alice", "alice", "u-1", True, True))
        self.assertFalse(directory.person({"uid": ["x"], "memberOf": ["cn=konbi,ou=groups,dc=x"]}).member)   # no address
    def test_usernames(self):
        self.assertEqual([directory.uid_of(u) for u in ("Alice", "alice@konbi.test", "a", "x y", None)], ["alice", "", "", "", ""])

    def test_whom_the_webmail_names(self):
        # ada's address starts with another person's username (an address change).
        owners = {"countess@example.org": ["ada"], "twice@example.org": ["ada", "bob"]}
        with mock.patch.object(directory, "uids_of_mail", lambda mail: owners.get(mail, [])):
            self.assertEqual(directory.signed_in("Countess@example.org"), "ada")       # not the person named countess
            self.assertEqual(directory.signed_in("Ada"), "ada")
            for unknown in ("ada@example.org", "nobody@example.org", "twice@example.org", "x y", "", None):
                self.assertEqual(directory.signed_in(unknown), "", unknown)

    def test_an_address_is_matched_whole(self):
        entries = [directory.Person("ada", "Countess@example.org", "Ada", "u-1", True)]
        with mock.patch.object(directory, "_search", return_value=entries) as search:
            self.assertEqual(directory.uids_of_mail("countess@example.org"), ["ada"])
            self.assertEqual(directory.uids_of_mail("*@example.org"), [])
        self.assertEqual(search.call_args.args[0], r"(mail=\2a@example.org)")             # nothing in it is a wildcard

class Rooms(Chatto):
    """With Chatto's rooms and room groups: names of 30 characters at most, each once."""
    def __init__(self):
        super().__init__(); self.groups, self.rooms, self.refused = {"G0": "Lobby"}, {}, set()

    def api(self, path, body, token=None):
        method = path.split("/")[-1]
        if method in self.refused: return 503, {"message": "no"}
        if method == "ListRoomGroups":
            return 200, {"groups": [{"id": g, "name": n, "items": [{"room": dict(r, id=i)} for i, r in self.rooms.items() if r["groupId"] == g]}
                                    for g, n in self.groups.items()]}
        if method == "CreateRoomGroup":
            g = f"G{len(self.groups)}"; self.groups[g] = body["name"]; return 200, {"group": {"id": g}}
        if method in ("CreateRoom", "UpdateRoom"):
            name = body["name"]; assert len(name) <= 30, name
            if any(r["name"].lower() == name.lower() and i != body.get("roomId") for i, r in self.rooms.items()): return 409, {"message": "taken"}
            if method == "UpdateRoom": self.rooms[body["roomId"]].update(name=name, description=body["description"]); return 200, {}
            i = f"R{len(self.rooms)}"
            self.rooms[i] = {"name": name, "description": body["description"], "groupId": body["groupId"], "members": set(), "denied": set()}
            return 200, {"room": dict(self.rooms[i], id=i)}
        if method == "SetRolePermission" and body["scope"]["kind"].endswith("ROOM"):
            self.rooms[body["scope"]["id"]]["denied"].add(body["permission"])
        room = self.rooms.get(body.get("roomId"))
        if method in ("ArchiveRoom", "UnarchiveRoom"): room["archived"] = method == "ArchiveRoom"; return 200, {}
        if method == "ListMembers":
            ids, at = sorted(room["members"]), body["page"]["offset"]
            return 200, {"userIds": ids[at:at + 1], "page": {"hasMore": at + 1 < len(ids)}}       # a page of one
        if method == "AddMember":
            assert {"room.list", "room.join"} <= room["denied"], "someone in a room open to all"
            room["members"].add(body["userId"]); return 200, {}
        if method == "RemoveMember": room["members"].discard(body["userId"]); return 200, {}
        return super().api(path, body, token)

class ProjectRooms(unittest.TestCase):
    def setUp(self):
        Service.setUp(self)
        self.chatto = Rooms(); self.projects = {}
        patches = [mock.patch.object(chatto, name, getattr(self.chatto, name)) for name in ("operator", "find_user", "exists", "get_user", "api")]
        patches.append(mock.patch.object(directory, "projects", lambda: dict(self.projects)))
        for p in patches: p.start(); self.addCleanup(p.stop)
        accounts.sync_once()

    def project(self, who="p1", name="Dupont villa", ref="2026-014", archived=False, members=("alice",)):
        self.projects[who] = directory.Project(who, name, ref, archived, frozenset(members))
    def id(self, uid): return accounts.record(uid)["id"]
    def only(self):
        (room,) = self.chatto.rooms.values(); return room

    def test_a_room_only_the_team_can_see(self):
        self.project(members=("alice", "bob", "nobody")); project_rooms.sync(); project_rooms.sync()
        room = self.only()
        self.assertEqual((room["name"], room["description"], self.chatto.groups[room["groupId"]]),
                         ("Dupont villa", "Dupont villa · 2026-014", "Projects"))
        self.assertEqual((room["members"], room["denied"]), ({self.id("alice"), self.id("bob")}, {"room.list", "room.join"}))
        self.assertIn(("everyone", "room.create", "PERMISSION_DECISION_DENY", "PERMISSION_SCOPE_KIND_GROUP"), self.chatto.permissions)

    def test_the_group_is_there_without_projects(self):
        project_rooms.sync(); project_rooms.sync()
        self.assertEqual(list(self.chatto.groups.values()), ["Lobby", "Projects"])

    def test_members_follow_the_team_and_bots_stay(self):
        self.project(members=("alice", "bob")); project_rooms.sync(); self.only()["members"].add("a-bot")
        self.project(members=("bob",)); project_rooms.sync()
        self.assertEqual(self.only()["members"], {self.id("bob"), "a-bot"})

    def test_renamed_archived_removed_and_back(self):
        self.project(); project_rooms.sync()
        self.only()["name"] = "ours"; project_rooms.sync()
        self.assertEqual(self.only()["name"], "ours")                      # an administrator's name stays
        self.project(name="Dupont house", ref=""); project_rooms.sync()
        self.assertEqual((self.only()["name"], self.only()["description"]), ("Dupont house", "Dupont house"))
        self.project(archived=True); project_rooms.sync(); self.assertTrue(self.only()["archived"])
        self.project(); project_rooms.sync(); self.assertFalse(self.only()["archived"])
        self.project("p2", "Other", members=("bob",)); del self.projects["p1"]; project_rooms.sync()
        self.assertEqual([bool(r.get("archived")) for r in self.chatto.rooms.values()], [True, False])

    def test_no_room_for_a_finished_project_and_none_changed_when_the_directory_is_empty(self):
        self.project(archived=True); project_rooms.sync(); self.assertEqual(self.chatto.rooms, {})
        self.project(); project_rooms.sync(); self.projects.clear(); project_rooms.sync()
        self.assertFalse(self.only().get("archived"))

    def test_long_and_taken_names(self):
        long = "Renovation of the old school gymnasium"
        self.project(name=long); self.project("p2", long + " annex"); project_rooms.sync()
        self.assertEqual([r["name"] for r in self.chatto.rooms.values()],
                         ["Renovation of the old school…", "Renovation of the old schoo… 2"])
        self.assertEqual(self.chatto.rooms["R0"]["description"], long + " · 2026-014")

    def test_a_new_project_under_an_old_name_starts_empty(self):
        self.project(); project_rooms.sync(); self.projects.clear()
        self.project("p9", members=("bob",)); project_rooms.sync()
        self.assertEqual([(r["name"], r["members"]) for r in self.chatto.rooms.values()],
                         [("Dupont villa", {self.id("alice")}), ("Dupont villa 2", {self.id("bob")})])

    def test_nobody_joins_before_the_room_is_private(self):
        self.project(); self.chatto.refused = {"SetRolePermission"}
        with self.assertRaises(chatto.Error): project_rooms.sync()         # not even the group yet
        self.chatto.refused = set(); project_rooms.sync()
        self.assertEqual(self.only()["members"], {self.id("alice")})

    def test_the_messages_on_a_projects_page(self):
        self.project(members=("alice",)); project_rooms.sync()
        said = lambda i, **m: {"messagePosted": {"message": {"id": i, "actorId": self.id("alice"), "createdAt": i, **m}}}
        events = [said(f"m{n}", body=f"text {n}") for n in range(12)]
        events += [{"userJoinedRoom": {}}, said("gone", deletedAt="now"),
                   said("last", body="x" * 2100, attachments=[{"filename": "a.jpg"}], thread={"replyCount": 2})]
        page = {"page": {"events": events, "includes": {"users": {self.id("alice"): {"login": "alice", "displayName": "Alice Test"}}}}}
        answer = self.chatto.api
        with mock.patch.object(chatto, "api", lambda path, body, token=None: (200, page) if path.endswith("GetRoomEvents") else answer(path, body, token)):
            got = project_rooms.messages("alice", "Dupont villa")
        self.assertEqual([m["id"] for m in got["messages"]], ["last"] + [f"m{n}" for n in range(11, 2, -1)])
        self.assertEqual({k: got["messages"][0][k] for k in ("name", "mail", "files", "replies")},
                         {"name": "Alice Test", "mail": "alice@konbi.test", "files": ["a.jpg"], "replies": 2})
        self.assertEqual(len(got["messages"][0]["text"]), 2001)
        for who, name in (("bob", "Dupont villa"), ("alice", "No such project")):
            with self.assertRaises(chatto.Error) as e: project_rooms.messages(who, name)
            self.assertEqual(e.exception.status, 403)

    def test_a_directory_entry(self):
        p = directory.project({"cn": ["Lumière"], "konbiproject": ["-"], "projectstatus": ["archived"], "entryuuid": ["u1"],
                               "uniquemember": ["uid=Alice,ou=people,dc=x", "uid=bob,ou=people,dc=x"]})
        self.assertEqual(p, directory.Project("u1", "Lumière", "", True, frozenset({"alice", "bob"})))

class Http(unittest.TestCase):
    SECRET = b"p" * 40

    @classmethod
    def setUpClass(cls):
        cls.servers = [ThreadingHTTPServer(("127.0.0.1", 0), h) for h in (server.Provision, server.Tickets)]
        for s in cls.servers: threading.Thread(target=s.serve_forever, daemon=True).start()
    @classmethod
    def tearDownClass(cls):
        for s in cls.servers: s.shutdown(); s.server_close()

    def post(self, port, path, body, headers={}):
        url = f"http://127.0.0.1:{self.servers[port].server_port}{path}"
        try:
            with urllib.request.urlopen(urllib.request.Request(url, body, headers), timeout=5) as r: return r.status, json.load(r)
        except urllib.error.HTTPError as e: return e.code, json.load(e)

    def provision(self, secret=SECRET, ts=None, credential="api", user="alice@konbi.test"):
        body = json.dumps({"pluginId": "chat", "credentialId": credential, "username": user,
                           "ts": ts or int(time.time())}).encode()
        return self.post(0, "/provision", body, {"X-Provision-Signature": hmac.new(secret, body, hashlib.sha256).hexdigest()})

    def test_provision_needs_a_fresh_signed_request(self):
        with mock.patch.object(server, "PROVISION_SECRET", self.SECRET), mock.patch.object(accounts, "log"), \
             mock.patch.object(accounts, "issue_api", lambda uid: f"token of {uid}"), \
             mock.patch.object(directory, "uids_of_mail", lambda mail: ["alice"] if mail == "alice@konbi.test" else []):
            self.assertEqual(self.provision()[1], {"secret": "token of alice", "origin": chatto.URL, "username": "alice"})
            self.assertEqual(self.provision(user="alice@example.org")[0], 403)           # nobody's address
            self.assertEqual(self.provision(secret=b"x" * 40)[0], 401)
            self.assertEqual(self.provision(ts=int(time.time()) - 600)[0], 401)
            self.assertEqual(self.provision(credential="other")[0], 404)
            self.assertEqual(self.provision(user="not a name")[0], 403)

    def test_project_messages_need_the_same_signature(self):
        def ask(secret):
            body = json.dumps({"username": "alice", "project": "P", "ts": int(time.time())}).encode()
            return self.post(0, "/project-messages", body, {"X-Provision-Signature": hmac.new(secret, body, hashlib.sha256).hexdigest()})
        with mock.patch.object(server, "PROVISION_SECRET", self.SECRET), mock.patch.object(accounts, "log"), \
             mock.patch.object(project_rooms, "messages", lambda uid, name: {"room": f"{uid}/{name}", "messages": []}):
            self.assertEqual(ask(self.SECRET), (200, {"room": "alice/P", "messages": []}))
            self.assertEqual(ask(b"x" * 40)[0], 401)

    def test_each_port_serves_its_own_calls(self):
        with mock.patch.object(server, "RELAY_SECRET", "r" * 40):
            self.assertEqual(self.post(1, "/provision", b"{}")[0], 404)
            self.assertEqual(self.post(0, "/redeem", b"{}")[0], 404)
            self.assertEqual(self.post(1, "/redeem", b'{"ticket":"x"}', {"X-Relay-Secret": "wrong"})[0], 403)
            self.assertEqual(self.post(1, "/ticket", b"x" * 5000)[0], 400)

if __name__ == "__main__":
    unittest.main()
