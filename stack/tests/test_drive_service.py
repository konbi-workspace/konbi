"""konbi's service for the Drive plugin on port 8004 (sftpgo-hooks drive_service.py), and
which keys provision.py hands out. No stack needed beyond the image:
  docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" sftpgo-hooks python3 /tests/test_drive_service.py"""
import http.client, json, os, sys, tempfile, threading, unittest
from http.server import ThreadingHTTPServer
from unittest import mock
sys.path.insert(0, "/app")
import drive_service as ds, places, provision

class Service(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), ds.Handler)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls): cls.server.shutdown(); cls.server.server_close()

    def setUp(self):
        folder = tempfile.TemporaryDirectory(); self.addCleanup(folder.cleanup)
        for patch in (mock.patch.object(ds, "KEYS", folder.name + "/keys.json"),
                      mock.patch.object(ds.Handler, "log_message", lambda *a: None)):
            patch.start(); self.addCleanup(patch.stop)
        self.key = ds.issue("alice", None)

    def ask(self, method, path, key=None, body=None):
        c = http.client.HTTPConnection(*self.server.server_address, timeout=10)
        c.request(method, path, body, {"Authorization": f"Bearer {key}"} if key else {})
        r = c.getresponse(); raw = r.read(); c.close()
        return r.status, json.loads(raw) if raw else None

    def test_health_needs_no_key(self):
        self.assertEqual(self.ask("GET", "/healthz"), (200, {"ok": True}))

    def test_no_key_or_a_wrong_one_opens_nothing(self):
        for key in (None, "nonsense"):
            self.assertEqual(self.ask("GET", "/drive/shared", key)[0], 401)
            self.assertEqual(self.ask("POST", "/drive/move", key, "{}")[0], 401)

    def test_there_are_no_projects(self):
        self.assertEqual(self.ask("GET", "/project-folders", self.key), (200, []))            # Drive's save dialog
        self.assertEqual(self.ask("GET", "/project-folder?path=%2Fa", self.key), (200, {}))   # no project button
        for method, path in (("GET", "/projects"), ("GET", "/caldav/tokens"), ("GET", "/sort-prefs"), ("POST", "/project-folder")):
            self.assertEqual(self.ask(method, path, self.key)[0], 404, path)

    def test_shared_folders_are_the_key_holders(self):
        with mock.patch.object(places, "shared", lambda uid: [{"name": uid, "path": "/" + uid}]):
            self.assertEqual(self.ask("GET", "/drive/shared", self.key), (200, [{"name": "alice", "path": "/alice"}]))

    def test_a_move_and_its_refusal(self):
        moved = []
        with mock.patch.object(places, "move", lambda uid, src, dst: moved.append((uid, src, dst))):
            self.assertEqual(self.ask("POST", "/drive/move", self.key, '{"from": "/a", "to": "/b/a"}'), (200, {"ok": True}))
            self.assertEqual(self.ask("POST", "/drive/move", self.key, "not json")[0], 400)
        self.assertEqual(moved, [("alice", "/a", "/b/a")])
        with mock.patch.object(places, "move", mock.Mock(side_effect=places.Error(409, "exists"))):
            self.assertEqual(self.ask("POST", "/drive/move", self.key, "{}"), (409, {"error": "exists"}))

    def test_a_new_key_replaces_the_older_one(self):
        newer = ds.issue("alice", None)
        self.assertEqual(self.ask("GET", "/project-folders", self.key)[0], 401)
        self.assertEqual(self.ask("GET", "/project-folders", newer)[0], 200)

    def test_a_key_of_an_app_that_was_removed_is_refused(self):
        with open(ds.KEYS, "w") as f: json.dump({"old": "alice", "older": "alice|projects"}, f)
        for key in ("old", "older"):
            self.assertEqual(self.ask("GET", "/project-folders", key)[0], 403)

class Provisioning(unittest.TestCase):
    def test_the_keys_handed_out(self):
        with mock.patch.dict(os.environ, {"IMMICH_URL": "http://immich-server:2283"}):
            self.assertEqual(set(provision.backends()), {"drive/sftpgo", "drive/projects", "tags/service", "photos/immich", "account/service", "admin/service"})

if __name__ == "__main__":
    unittest.main()
