"""Folders shared with people and groups (sftpgo-hooks shares.py, with places.py), against a stand-in
for SFTPGo, a stand-in directory and a folder for the data; no stack needed beyond the image:
  docker run --rm -v "$PWD/sftpgo-hooks:/app:ro" -v "$PWD/tests:/tests:ro" -e LDAP_BASE_DN=dc=x -e LDAP_BIND_DN=x \
    -e LDAP_BIND_PASSWORD=x -e SFTPGO_ADMIN_PASSWORD=x -e PUBLIC_ORIGIN=https://x konbi-sftpgo-hooks python3 /tests/test_shares.py"""
import os, sys, tempfile, unittest
from unittest import mock
sys.path.insert(0, "/app")
import connect, hooks, places, shares

PEOPLE = [{"id": "alice", "name": "Alice A", "groups": ["Design"]}, {"id": "bob", "name": "Bob B", "groups": ["Design"]},
          {"id": "carol", "name": "Carol C", "groups": []}, {"id": "dave", "name": "Dave D", "groups": ["Sales"]}]

class SFTPGo:
    """Users and folders, and the calls shares.py, places.py and hooks.py make."""
    def __init__(self):
        self.users = {u["id"]: {"username": u["id"], "permissions": {"/": ["*"]}, "virtual_folders": []} for u in PEOPLE}
        self.folders = {}

    def __call__(self, method, path, body=None, auth="admin", key=None):
        parts = path.split("?")[0].split("/")[3:]
        if parts[0] == "users" and len(parts) == 1: return 200, list(self.users.values())
        if parts[0] == "users":
            if method == "GET": return 200, self.users[parts[1]]
            if method == "PUT": self.users[parts[1]] = body; return 200, None
        if parts[0] == "folders":
            if method == "POST": self.folders[body["name"]] = body; return 201, None
            name = parts[1].replace("%20", " ")
            if method == "GET": return (200, self.folders[name]) if name in self.folders else (404, None)
            if method == "DELETE": self.folders.pop(name, None); return 200, None
        raise AssertionError((method, path))

    def mine(self, uid): return {f["virtual_path"]: f for f in self.users[uid]["virtual_folders"]}
    def perms(self, uid, path): return self.users[uid]["permissions"].get(path)

class Shares(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(); self.addCleanup(folder.cleanup)
        self.root = folder.name
        for uid in ("alice", "bob"): os.makedirs(f"{self.root}/data/{uid}/Work/Clients")
        os.makedirs(f"{self.root}/data/alice/Plan")
        self.sftpgo = SFTPGo(); self.private = False
        def lookup(uid):
            p = next((p for p in PEOPLE if p["id"] == uid), None)
            return (f"dn-{uid}", f"{uid}@konbi.test", True, p["groups"], p["name"]) if p else None
        for patch in (mock.patch.object(places, "STATE", self.root + "/places.json"), mock.patch.object(shares, "STATE", self.root + "/shares.json"),
                      mock.patch.object(hooks, "HOME_ROOT", self.root + "/data"), mock.patch.object(hooks, "lookup", lookup),
                      mock.patch.object(shares, "directory", lambda: (PEOPLE, ["Design", "Sales"])),
                      mock.patch.object(shares, "PRIVATE", False), mock.patch.object(connect, "sftpgo", self.sftpgo),
                      mock.patch.object(connect, "issue_key", lambda *a, **k: "key")):
            patch.start(); self.addCleanup(patch.stop)
        # the sign-in hooks' own folders aren't under test
        patch = mock.patch.object(hooks, "ensure_folders", lambda groups: None); patch.start(); self.addCleanup(patch.stop)

    def share(self, uid, path, *members): return shares.share(uid, path, list(members))
    def user(self, uid, right="rw", **more): return {"type": "user", "id": uid, "right": right, **more}
    def refused(self, call, *args):
        with self.assertRaises(places.Error) as e: call(*args)
        return e.exception.status, e.exception.code

    def test_a_folder_shared_with_a_person_is_theirs_to_read_and_write(self):
        sid = self.share("alice", "/Plan", self.user("bob"))
        self.assertEqual(self.sftpgo.folders[f"share-{sid}"]["mapped_path"], f"{self.root}/data/alice/Plan")
        mine = self.sftpgo.mine("bob")
        self.assertEqual(list(mine), ["/Plan"]); self.assertEqual(mine["/Plan"]["name"], f"share-{sid}")
        self.assertEqual(mine["/Plan"]["quota_size"], 0)
        self.assertIn("upload", self.sftpgo.perms("bob", "/Plan")); self.assertEqual(self.sftpgo.mine("alice"), {})

    def test_read_only_gets_no_write_permission(self):
        self.share("alice", "/Plan", self.user("bob", "r"))
        self.assertEqual(self.sftpgo.perms("bob", "/Plan"), ["list", "download"])

    def test_a_group_gives_the_folder_to_its_members_and_the_best_right_wins(self):
        sid = self.share("alice", "/Plan", {"type": "group", "id": "Design", "right": "r"})
        self.assertEqual(list(self.sftpgo.mine("bob")), ["/Plan"]); self.assertEqual(list(self.sftpgo.mine("dave")), [])
        self.assertEqual(self.sftpgo.mine("alice"), {})                      # not their own folder back
        shares.add("alice", sid, [self.user("bob")])
        self.assertIn("upload", self.sftpgo.perms("bob", "/Plan"))
        self.assertEqual(shares.received("carol", []), [])

    def test_taking_one_away_and_stopping(self):
        sid = self.share("alice", "/Plan", self.user("bob"), self.user("carol", "r"))
        shares.unshare("alice", sid, "user:bob")
        self.assertEqual(self.sftpgo.mine("bob"), {}); self.assertEqual(list(self.sftpgo.mine("carol")), ["/Plan"])
        shares.unshare("carol", sid, "user:carol")                            # leaving
        self.assertEqual(self.sftpgo.mine("carol"), {})
        shares.add("alice", sid, [self.user("bob")])
        shares.unshare("alice", sid)
        self.assertEqual(self.sftpgo.mine("bob"), {}); self.assertNotIn(f"share-{sid}", self.sftpgo.folders); self.assertEqual(shares.load(), {})
        self.assertTrue(os.path.isdir(f"{self.root}/data/alice/Plan"))       # nothing deleted

    def test_a_folder_moved_deleted_or_replaced_stops_being_shared(self):
        sid = self.share("alice", "/Plan", self.user("bob"))
        os.rename(f"{self.root}/data/alice/Plan", f"{self.root}/data/alice/Plan2")
        hooks.sync_folders()
        self.assertEqual(self.sftpgo.mine("bob"), {})
        self.assertTrue(shares.listing("alice")["owned"][0]["lost"])
        os.mkdir(f"{self.root}/data/alice/Plan")                              # another folder at that path: not it
        hooks.sync_folders(); self.assertEqual(self.sftpgo.mine("bob"), {})
        os.rmdir(f"{self.root}/data/alice/Plan"); os.rename(f"{self.root}/data/alice/Plan2", f"{self.root}/data/alice/Plan")
        hooks.sync_folders(); self.assertEqual(list(self.sftpgo.mine("bob")), ["/Plan"])   # the same one is back

    def test_sharing_on_is_limited(self):
        sid = self.share("alice", "/Plan", self.user("bob", "rw", share=True), self.user("carol", "r", share=True))
        shares.add("bob", sid, [self.user("dave", "r")])
        self.assertEqual(list(self.sftpgo.mine("dave")), ["/Plan"]); self.assertEqual(self.sftpgo.perms("dave", "/Plan"), ["list", "download"])
        self.assertEqual(self.refused(shares.add, "carol", sid, [self.user("dave", "rw")]), (403, "forbidden"))   # more than she has
        self.assertEqual(self.refused(shares.add, "bob", sid, [self.user("dave", "r", share=True)]), (403, "forbidden"))
        self.assertEqual(self.refused(shares.add, "bob", sid, [self.user("carol", "r")]), (403, "forbidden"))     # not theirs to change
        self.assertEqual(self.refused(shares.add, "dave", sid, [self.user("carol")]), (404, "not found"))
        self.assertEqual(self.refused(shares.unshare, "carol", sid, "user:dave"), (403, "forbidden"))
        self.assertEqual(self.refused(shares.unshare, "bob", sid), (403, "forbidden"))
        shares.unshare("bob", sid, "user:dave"); self.assertEqual(self.sftpgo.mine("dave"), {})

    def test_who_may_be_picked(self):
        self.assertEqual({c["id"] for c in shares.candidates("alice", "")}, {"Design", "Sales", "bob", "carol", "dave"})
        self.assertEqual([c["id"] for c in shares.candidates("alice", "dav")], ["dave"])
        with mock.patch.object(shares, "PRIVATE", True):
            self.assertEqual({c["id"] for c in shares.candidates("alice", "")}, {"Design", "bob"})
            self.assertEqual(self.refused(self.share, "alice", "/Plan", self.user("dave")), (404, "no such person"))
            self.assertEqual({c["id"] for c in shares.candidates("carol", "")}, set())

    def test_refusals(self):
        os.symlink(f"{self.root}/data/bob/Work", f"{self.root}/data/alice/Link")
        for path in ("/", "/Nowhere", "/Link", None):
            self.assertIn(self.refused(self.share, "alice", path, self.user("bob"))[0], (400, 404), path)
        self.assertEqual(self.refused(self.share, "alice", "/Plan", self.user("alice")), (400, "bad member"))
        self.assertEqual(self.refused(self.share, "alice", "/Plan", self.user("bob", "x")), (400, "bad right"))
        self.assertEqual(self.refused(self.share, "alice", "/Plan", {"type": "root", "id": "x", "right": "r"}), (400, "bad member"))
        self.assertEqual(shares.load(), {}); self.assertEqual(self.sftpgo.folders, {})

    def test_the_listing_tells_each_side(self):
        sid = self.share("alice", "/Plan", self.user("bob", "r", share=True))
        owned = shares.listing("alice")["owned"][0]
        self.assertEqual((owned["id"], owned["path"], owned["lost"]), (sid, "/Plan", False))
        self.assertEqual(owned["members"][0]["name"], "Bob B")
        got = shares.listing("bob")["received"][0]
        self.assertEqual((got["owner"], got["right"], got["share"]), ("alice", "r", True))
        self.assertEqual(shares.listing("carol"), {"owned": [], "received": []})

    def test_a_given_folder_goes_into_ones_own_folder_and_keeps_its_name(self):
        self.share("alice", "/Plan", self.user("bob"))
        places.move("bob", "/Plan", "/Work/Clients/Plan")
        self.assertEqual(list(self.sftpgo.mine("bob")), ["/Work/Clients/Plan"]); self.assertIn("upload", self.sftpgo.perms("bob", "/Work/Clients/Plan"))
        self.assertEqual(self.refused(places.move, "bob", "/Work/Clients/Plan", "/Work/Other"), (409, "keeps name"))
        hooks.sync_folders(); self.assertEqual(list(self.sftpgo.mine("bob")), ["/Work/Clients/Plan"])    # kept where they put it
        self.assertEqual(places.shared("bob")[0]["name"], "Plan")

    def test_the_shares_carry_on_next_to_a_network_folder_and_a_group(self):
        self.sftpgo.users["bob"]["virtual_folders"] = [{"name": "net-bob-0a0a0a0a", "virtual_path": "/Plan"}]
        self.share("alice", "/Plan", self.user("bob"))
        self.assertEqual(sorted(self.sftpgo.mine("bob")), ["/Plan", "/Plan (2)"])
        self.assertTrue(any(f["name"].startswith("net-") for f in self.sftpgo.users["bob"]["virtual_folders"]))

if __name__ == "__main__":
    unittest.main()
