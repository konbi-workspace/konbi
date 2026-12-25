"""The rooms a team starts with (chat-service/accounts.py, set_rooms)."""
import contextlib, sys, types, unittest
from unittest import mock

def load():
    stubs = {name: types.ModuleType(name) for name in ("chatto", "directory")}
    stubs["chatto"].Error = type("Error", (Exception,), {})
    stubs["directory"].Person = lambda *a: a
    with mock.patch.dict(sys.modules, stubs):
        sys.path.insert(0, "/app")
        sys.modules.pop("accounts", None)
        import accounts
    return accounts

class StartingRooms(unittest.TestCase):
    def setUp(self):
        self.a = a = load()
        self.state = {}; self.made = []
        a.read = lambda: self.state
        @contextlib.contextmanager
        def change(): yield self.state
        a.change = change
        a._service_token = lambda: "tok"
        a.log = lambda text: None
        def call(method, body, token):
            if method.endswith("ListRoomGroups"): return {"groups": [{"id": "G1", "name": "Lobby"}]}
            if method.endswith("CreateRoom"): self.made.append(body["name"]); return {"room": {"id": "R" + str(len(self.made))}}
            return {}
        a._call = call

    def test_a_new_server_gets_them_in_english(self):
        self.a.set_rooms()
        self.assertEqual(self.made, ["general", "announcements", "help", "coffee-break"])

    def test_a_server_with_the_former_names_gets_no_second_set(self):
        for done in (["général", "annonces", "entraide", "pause-café"], ["général"]):
            self.state["rooms"] = done
            self.a.set_rooms()
            self.assertEqual(self.made, [])

if __name__ == "__main__": unittest.main()
