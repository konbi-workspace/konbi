"""Where each person keeps the shared folders (sftpgo-hooks places.py), against a stand-in
for SFTPGo and a folder for its data; no stack needed beyond the image:
  docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" sftpgo-hooks python3 /tests/test_places.py"""
import os, sys, tempfile, unittest, urllib.parse
from unittest import mock
sys.path.insert(0, "/app")
import connect, hooks, places

class SFTPGo:
    """One user, alice, and the calls places.py makes."""
    def __init__(self, groups):
        self.user = {"username": "alice", "permissions": {"/": ["*"]},
                     "virtual_folders": [{"name": f"group-{g}", "virtual_path": f"/{g}"} for g in groups]}
        self.moved, self.refuse = [], False

    def __call__(self, method, path, body=None, auth="admin", key=None):
        if method == "GET": return 200, self.user
        if method == "PUT":
            if self.refuse: return 500, None
            self.user = body; return 200, None
        if method == "POST" and path.startswith("/api/v2/user/file-actions/move?"):
            self.moved.append(dict(urllib.parse.parse_qsl(path.split("?", 1)[1]))); return 200, None
        raise AssertionError((method, path))

    def paths(self): return sorted(f["virtual_path"] for f in self.user["virtual_folders"])

class Places(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(); self.addCleanup(folder.cleanup)
        self.home = os.path.join(folder.name, "data", "alice")
        os.makedirs(self.home + "/Work/Clients")
        self.sftpgo = SFTPGo(["Design", "konbi"])
        for patch in (mock.patch.object(places, "STATE", folder.name + "/places.json"),
                      mock.patch.object(hooks, "HOME_ROOT", folder.name + "/data"),
                      mock.patch.object(hooks, "lookup", lambda uid: ("dn", "alice@konbi.test", True, [], "Alice")),
                      mock.patch.object(connect, "sftpgo", self.sftpgo),
                      mock.patch.object(connect, "issue_key", lambda *a, **k: "key")):
            patch.start(); self.addCleanup(patch.stop)

    def refused(self, src, dst):
        with self.assertRaises(places.Error) as e: places.move("alice", src, dst)
        return e.exception.status, e.exception.code

    def test_a_shared_folder_goes_into_ones_own_folder_and_back(self):
        places.move("alice", "/Design", "/Work/Clients/Design")
        self.assertEqual(self.sftpgo.paths(), ["/Work/Clients/Design", "/konbi"])
        self.assertEqual(places.load(), {"alice": {"Design": "/Work/Clients"}})
        self.assertEqual(places.shared("alice")[0], {"name": "Design", "path": "/Work/Clients/Design"})
        places.move("alice", "/Work/Clients/Design", "/Design")
        self.assertEqual(self.sftpgo.paths(), ["/Design", "/konbi"])
        self.assertEqual(places.load(), {})

    def test_a_folder_holding_one_moves_with_it(self):
        places.move("alice", "/Design", "/Work/Clients/Design")
        places.move("alice", "/Work/Clients", "/Clients")
        self.assertEqual(self.sftpgo.moved, [{"path": "/Work/Clients", "target": "/Clients"}])
        self.assertEqual(self.sftpgo.paths(), ["/Clients/Design", "/konbi"])

    def test_refusals(self):
        os.mkdir(self.home + "/Work/Design")
        os.symlink(self.home + "/Work", self.home + "/Link")
        self.assertEqual(self.refused("/Design", "/Nowhere/Design"), (404, "not found"))
        self.assertEqual(self.refused("/Design", "/Link/Clients/Design"), (404, "not found"))
        self.assertEqual(self.refused("/Design", "/Work/Design"), (409, "exists"))
        self.assertEqual(self.refused("/Design", "/konbi/Design"), (409, "inside shared"))
        self.assertEqual(self.refused("/Design", "/Work/Other"), (409, "keeps name"))
        self.assertEqual(self.refused("/Work", "/Work2"), (409, "not shared"))
        for src, dst in (("/", "/a"), ("/Design", "/Design/Design"), ("/Design", "/Work/../Design"), (None, "/a")):
            self.assertEqual(self.refused(src, dst), (400, "bad path"), (src, dst))
        self.assertEqual(places.load(), {})
        self.assertEqual(self.sftpgo.paths(), ["/Design", "/konbi"])

    def test_what_sftpgo_refuses_is_not_remembered(self):
        self.sftpgo.refuse = True
        self.assertEqual(self.refused("/Design", "/Work/Design"), (502, "upstream"))
        self.assertEqual(places.load(), {})

    def test_something_of_ones_own_at_the_place_sends_the_folder_to_the_top(self):
        places.move("alice", "/Design", "/Work/Design")
        os.mkdir(self.home + "/Work/Design")
        self.assertEqual(places.where("alice", "Design", "Design"), "/Design")

if __name__ == "__main__":
    unittest.main()
