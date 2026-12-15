"""A closed Chat room for an LLDAP group (chat-service/accounts.py, set_group_room)."""
import contextlib, os, sys, types, unittest
from unittest import mock

def load():
    stubs = {name: types.ModuleType(name) for name in ("chatto", "directory")}
    stubs["chatto"].Error = type("Error", (Exception,), {})
    stubs["chatto"].operator = lambda *a, **k: {}
    stubs["directory"].group_members = lambda name: None
    stubs["directory"].Person = lambda *a: a
    with mock.patch.dict(sys.modules, stubs):
        sys.path.insert(0, "/app")
        sys.modules.pop("accounts", None)
        import accounts
    return accounts

class GroupRoom(unittest.TestCase):
    def setUp(self):
        self.a = a = load()
        self.state = {"people": {}}; self.calls = []; self.ops = []
        a.read = lambda: self.state
        @contextlib.contextmanager
        def change(): yield self.state
        a.change = change
        a._service_token = lambda: "tok"
        a.log = lambda text: None
        def call(method, body, token):
            self.calls.append((method.split("/")[-1], body))
            if method.endswith("ListRoomGroups"): return {"groups": [{"id": "G1", "name": "Salons"}]}
            if method.endswith("CreateRoom"): return {"room": {"id": "R1"}}
            return {}
        a._call = call
        a.chatto.operator = lambda method, body: self.ops.append((method, body["userId"], body["roleName"]))
        self.people = {"alice": {"id": "U-alice"}, "bob": {"id": "U-bob"}}

    def sync(self, members):
        self.a.directory.group_members = lambda name: members
        self.a.set_group_room("groupe de beta testeur", "retours", self.people)

    def test_closed_first_then_members_follow_the_group(self):
        self.sync({"alice"})
        names = [c[0] for c in self.calls]
        self.assertEqual(names.count("CreateRole"), 1); self.assertEqual(names.count("CreateRoom"), 1)
        everyone = [c[1] for c in self.calls if c[0] == "SetRolePermission" and c[1]["roleName"] == "everyone"]
        self.assertEqual({(c["permission"], c["decision"]) for c in everyone}, {(p, "PERMISSION_DECISION_DENY") for p in ("room.join", "room.list", "message.read")})
        self.assertEqual(self.ops, [("AssignRole", "U-alice", "group-groupe-de-beta-testeur")])
        self.assertEqual(self.state["groupRooms"]["retours"]["members"], ["alice"])
        self.calls.clear(); self.ops.clear()
        self.sync({"alice", "bob", "ghost"})                              # ghost has no chat account: skipped
        self.assertEqual([c[0] for c in self.calls], ["AddMember"]); self.assertEqual(self.ops, [("AssignRole", "U-bob", "group-groupe-de-beta-testeur")])
        self.calls.clear(); self.ops.clear()
        self.sync({"bob"})                                                # alice left the group
        self.assertEqual([c[0] for c in self.calls], ["RemoveMember"]); self.assertEqual(self.ops, [("RevokeRole", "U-alice", "group-groupe-de-beta-testeur")])
        self.assertEqual(self.state["groupRooms"]["retours"]["members"], ["bob"])

    def test_directory_that_cannot_answer_changes_nothing(self):
        self.sync(None)
        self.assertEqual(self.calls, []); self.assertNotIn("groupRooms", self.state)

    def test_config(self):
        with mock.patch.dict(os.environ, {"CHAT_GROUP_ROOMS": "groupe de beta testeur=retours; autre = salon ;bad"}):
            self.assertEqual(self.a.group_rooms(), [("groupe de beta testeur", "retours"), ("autre", "salon")])

if __name__ == "__main__": unittest.main()
