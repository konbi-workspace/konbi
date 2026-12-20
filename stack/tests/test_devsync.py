"""Sync with my devices (sftpgo-hooks devsync.py), against a stand-in Syncthing:
  docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" sftpgo-hooks python3 /tests/test_devsync.py"""
import sys, unittest
from unittest import mock
sys.path.insert(0, "/app")
import devsync, key_routes, places

A = "ABCDEFG-HIJKLMN-OPQRSTU-VWXYZ23-4567ABC-DEFGHIJ-KLMNOPQ-RSTUVWX"
B = "BBCDEFG-HIJKLMN-OPQRSTU-VWXYZ23-4567ABC-DEFGHIJ-KLMNOPQ-RSTUVWX"
SERVER = "SSSSSSS-HIJKLMN-OPQRSTU-VWXYZ23-4567ABC-DEFGHIJ-KLMNOPQ-RSTUVWX"

REAL = devsync._st

class Fake:
    """Just enough of Syncthing's REST API."""
    def __init__(self): self.devices, self.folders, self.calls, self.pending, self.offered = {}, {}, [], {}, {}
    def __call__(self, method, path, body=None):
        self.calls.append((method, path))
        path_q, path = path, path.split("?")[0]
        if path == "/rest/cluster/pending/devices":
            if method == "DELETE": self.pending.pop(path_q.split("device=")[1], None); return 200, None
            return 200, self.pending
        if path == "/rest/cluster/pending/folders":
            if method == "DELETE": self.offered.pop(path_q.split("folder=")[1].split("&")[0], None); return 200, None
            return 200, self.offered
        if path == "/rest/system/status": return 200, {"myID": SERVER}
        if path == "/rest/config/options": return 200, None
        if path == "/rest/system/connections": return 200, {"connections": {A: {"connected": True, "at": "now"}}}
        if path.startswith("/rest/db/status"): return 200, {"state": "idle", "globalBytes": 100, "needBytes": 0}
        if path == "/rest/config/devices": return 200, list(self.devices.values())
        if path == "/rest/config/folders": return 200, list(self.folders.values())
        kind, ident = path.rsplit("/", 2)[-2:]
        store = self.devices if kind == "devices" else self.folders
        if method == "PUT": store[ident] = body
        elif method == "PATCH": store[ident].update(body)
        elif method == "DELETE": del store[ident]
        return 200, None

class Sync(unittest.TestCase):
    def setUp(self):
        self.st = Fake()
        for p in (mock.patch.object(devsync, "_st", self.st), mock.patch.object(places, "own_folder", lambda uid, v: v != "/net"),
                  mock.patch.object(devsync, "conflicts", lambda *a, **k: 0), mock.patch.object(devsync, "_count_space", lambda *a: None)):
            p.start(); self.addCleanup(p.stop)

    def test_a_device_and_a_folder(self):
        devsync.add_device("ada", {"id": A.lower(), "name": "Laptop"})
        made = devsync.add_folder("ada", {"path": "/Documents/Work"})
        folder = self.st.folders[made["id"]]
        self.assertEqual([d["deviceID"] for d in folder["devices"]], [SERVER, A])
        self.assertEqual(folder["versioning"]["type"], "staggered")
        self.assertEqual(folder["path"], "/srv/sftpgo/data/ada/Documents/Work")
        out = devsync.listing("ada")
        self.assertEqual((out["id"], out["devices"][0]["name"], out["devices"][0]["connected"]), (SERVER, "Laptop", True))
        self.assertEqual((out["folders"][0]["path"], out["folders"][0]["state"], out["folders"][0]["percent"]), ("/Documents/Work", "idle", 100))

    def test_a_new_device_gets_the_folders_and_a_removed_one_loses_them(self):
        made = devsync.add_folder("ada", {"path": "/a"})
        devsync.add_device("ada", {"id": A, "name": "x"})
        self.assertIn(A, [d["deviceID"] for d in self.st.folders[made["id"]]["devices"]])
        devsync.remove_device("ada", A)
        self.assertNotIn(A, [d["deviceID"] for d in self.st.folders[made["id"]]["devices"]])
        self.assertEqual(self.st.devices, {})

    def test_nobody_sees_or_touches_another_person(self):
        devsync.add_device("ada", {"id": A, "name": "x"})
        bob = devsync.add_folder("bob", {"path": "/b"})
        self.assertEqual(devsync.listing("bob")["devices"], [])
        self.assertEqual(devsync.listing("ada")["folders"], [])
        with self.assertRaises(devsync.Error) as e: devsync.remove_device("bob", A)
        self.assertEqual(e.exception.status, 404)
        with self.assertRaises(devsync.Error): devsync.remove_folder("ada", bob["id"])
        with self.assertRaises(devsync.Error) as e: devsync.add_device("bob", {"id": A, "name": "mine now"})
        self.assertEqual(e.exception.code, "device in use")
        self.assertNotIn(A, [d["deviceID"] for d in self.st.folders[bob["id"]]["devices"]])

    def test_what_is_refused(self):
        for bad in ({"id": "nonsense", "name": "x"}, {"id": A, "name": ""}, {"id": A, "name": "a/b"}, {"id": SERVER, "name": "me"}):
            with self.assertRaises(devsync.Error, msg=bad): devsync.add_device("ada", bad)
        for bad in ("/", "", "/.hidden", "/a/../b", "/a/.stversions", "/net", None, 3):
            with self.assertRaises(devsync.Error, msg=bad): devsync.add_folder("ada", {"path": bad})
        with self.assertRaises(devsync.Error): devsync.add_device("a/b", {"id": A, "name": "x"})

    def test_folders_do_not_overlap(self):
        devsync.add_folder("ada", {"path": "/a/b"})
        for path in ("/a", "/a/b/c", "/a/b"):
            with self.assertRaises(devsync.Error, msg=path) as e: devsync.add_folder("ada", {"path": path})
            self.assertEqual(e.exception.code, "folder overlaps")
        devsync.add_folder("ada", {"path": "/a/bc"})            # a sibling that starts the same is not inside

    def test_the_limits(self):
        for i in range(devsync.MOST_FOLDERS): devsync.add_folder("ada", {"path": f"/f{i}"})
        with self.assertRaises(devsync.Error): devsync.add_folder("ada", {"path": "/more"})
        letters = "ABCDEFGHIJ"
        for i in range(devsync.MOST_DEVICES): devsync.add_device("ada", {"id": letters[i] + A[1:], "name": f"d{i}"})
        with self.assertRaises(devsync.Error): devsync.add_device("ada", {"id": "Z" + A[1:], "name": "one more"})

    def test_a_device_that_added_the_server_is_offered_to_the_one_looking(self):
        late = {"time": "2999-01-01T00:00:00Z", "name": "Phone/x", "address": "203.0.113.9:5555"}
        old = {"time": "2001-01-01T00:00:00Z", "name": "Old", "address": "203.0.113.8:1"}
        self.st.pending = {A: late, B: old}
        self.assertEqual(devsync.listing("ada")["candidates"], [])           # nobody is looking yet
        self.assertIsNone(devsync.listing("ada")["looked_for"])
        devsync.look("ada")
        self.assertIn(devsync.listing("ada")["looked_for"], (0, 1))
        out = devsync.listing("ada")
        self.assertEqual((out["looking"], out["candidates"]), (True, [{"id": A, "name": "Phone x"}]))     # not the old one, no address
        self.assertEqual(devsync.listing("bob")["candidates"], [])           # nor the others
        devsync.add_device("ada", {"id": A, "name": "Phone"})
        self.assertEqual(devsync.listing("ada")["candidates"], [])
        self.assertNotIn(A, self.st.pending)

    def test_a_folder_offered_by_my_device_is_taken_where_i_choose(self):
        devsync.add_device("ada", {"id": A, "name": "Phone"})
        devsync.add_device("bob", {"id": B, "name": "Bob's"})
        self.st.offered = {"abcd-1234": {"offeredBy": {A: {"label": "DCIM/../Camera", "time": "2026-01-01T00:00:00Z"}}},
                           "bobs-one": {"offeredBy": {B: {"label": "Private"}}},
                           "enc": {"offeredBy": {A: {"label": "Locked", "receiveEncrypted": True}}}}
        seen = devsync.listing("ada")["offers"]
        self.assertEqual(seen, [{"id": "abcd-1234", "label": "DCIM/../Camera", "device": "Phone", "device_id": A}])    # not Bob's, not the encrypted one
        self.assertEqual([o["id"] for o in devsync.listing("bob")["offers"]], ["bobs-one"])
        with self.assertRaises(devsync.Error) as e: devsync.accept_offer("ada", {"id": "bobs-one", "parent": "/"})
        self.assertEqual(e.exception.status, 404)
        with self.assertRaises(devsync.Error): devsync.accept_offer("ada", {"id": "abcd-1234", "parent": "/net"})
        with self.assertRaises(devsync.Error): devsync.accept_offer("ada", {"id": "abcd-1234", "parent": "/a/../b"})
        done = devsync.accept_offer("ada", {"id": "abcd-1234", "parent": "/Photos"})
        self.assertEqual(done, {"id": "abcd-1234", "path": "/Photos/DCIM .. Camera"})
        folder = self.st.folders["abcd-1234"]
        self.assertEqual((folder["label"], folder["path"]), ("ada:/Photos/DCIM .. Camera", "/srv/sftpgo/data/ada/Photos/DCIM .. Camera"))
        self.assertIn(A, [d["deviceID"] for d in folder["devices"]])
        self.assertEqual(devsync.listing("ada")["offers"], [])
        self.assertEqual(devsync.listing("ada")["folders"][0]["path"], "/Photos/DCIM .. Camera")
        devsync.remove_folder("ada", "abcd-1234")

    def test_an_offer_cannot_take_a_folder_id_in_use(self):
        devsync.add_device("ada", {"id": A, "name": "Phone"})
        mine = devsync.add_folder("ada", {"path": "/a"})
        self.st.offered = {mine["id"]: {"offeredBy": {A: {"label": "x"}}}}
        self.assertEqual(devsync.listing("ada")["offers"], [])

    def test_the_paths_of_my_synced_folders(self):
        devsync.add_folder("ada", {"path": "/b/c"}); devsync.add_folder("ada", {"path": "/a"}); devsync.add_folder("bob", {"path": "/x"})
        self.assertEqual(devsync.paths("ada"), {"paths": ["/a", "/b/c"]})
        self.assertTrue(key_routes.allowed("drive-projects", "GET", "/drive/sync/paths"))

    def test_the_window_ends(self):
        self.st.pending = {A: {"time": "2999-01-01T00:00:00Z", "name": "P"}}
        devsync.look("ada")
        with mock.patch.object(devsync, "WINDOW", -1):
            self.assertEqual(devsync.listing("ada")["candidates"], [])

    def test_discovery_stays_off(self):
        devsync.listing("ada")
        self.assertIn(("PATCH", "/rest/config/options"), self.st.calls)

    def test_without_the_key_it_is_not_available(self):
        with mock.patch.object(devsync, "KEY", ""):
            with self.assertRaises(devsync.Error) as e: REAL("GET", "/rest/system/status")
        self.assertEqual(e.exception.status, 503)

    def test_drive_s_key_opens_the_routes(self):
        for method, path in (("GET", "/drive/sync"), ("POST", "/drive/sync/devices"), ("POST", "/drive/sync/folders"), ("POST", "/drive/sync/look"),
                             ("DELETE", "/drive/sync/devices/" + A), ("DELETE", "/drive/sync/folders/konbi-0a1b2c3d4e5f"), ("DELETE", "/drive/sync/folders/abcd-1234"), ("POST", "/drive/sync/offers")):
            self.assertTrue(key_routes.allowed("drive-projects", method, path), path)
        self.assertFalse(key_routes.allowed("drive-projects", "DELETE", "/drive/sync"))
        self.assertFalse(key_routes.allowed("photos-immich", "GET", "/drive/sync"))

if __name__ == "__main__": unittest.main()
