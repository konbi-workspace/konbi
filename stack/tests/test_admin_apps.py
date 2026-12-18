"""Settings > Apps (sftpgo-hooks admin_apps.py), with the webmail's admin API faked:
  docker run --rm -v "$PWD/sftpgo-hooks:/app:ro" -v "$PWD/tests:/tests:ro" python:3-alpine python3 -I /tests/test_admin_apps.py"""
import sys, unittest
sys.path.insert(0, "/app")
import admin_apps as apps

class Fake:
    def __init__(self):
        self.plugins = [{"id": "drive", "name": "Drive", "version": "1", "enabled": True},
                        {"id": "admin", "name": "Users & groups", "version": "1", "enabled": True},
                        {"id": "weather", "name": "Weather", "version": "2", "enabled": False}]
        self.seen = []
    def __call__(self, m, path, body=None):
        self.seen.append((m, path, body))
        if m == "GET": return {"plugins": self.plugins}
        for p in self.plugins:
            if p["id"] == body["id"]: p["enabled"] = body["enabled"]

class Apps(unittest.TestCase):
    def test_list_puts_locked_last(self):
        self.assertEqual([(a["id"], a["enabled"], a["locked"]) for a in apps.apps(Fake())],
                         [("drive", True, False), ("weather", False, False), ("admin", True, True)])
    def test_turn_off_and_on(self):
        f = Fake()
        self.assertFalse(apps.route("PUT", ["drive"], lambda: {"enabled": False}, f)["enabled"])
        self.assertIn(("PATCH", "/api/admin/plugins", {"id": "drive", "enabled": False, "forceEnabled": False}), f.seen)
        self.assertTrue(apps.route("PUT", ["weather"], lambda: {"enabled": True}, f)["enabled"])
    def test_refusals(self):
        f = Fake()
        for p, b, status in [(["admin"], {"enabled": False}, 403), (["nope"], {"enabled": False}, 404),
                             (["drive"], {"enabled": "no"}, 400), (["../x"], {"enabled": True}, 404)]:
            with self.assertRaises(apps.Error) as e: apps.route("PUT", p, lambda b=b: b, f)
            self.assertEqual(e.exception.status, status)
        self.assertFalse([s for s in f.seen if s[0] == "PATCH"])
    def test_unknown_route(self):
        with self.assertRaises(apps.Error): apps.route("DELETE", ["drive"], lambda: {}, Fake())

unittest.main()
