"""Which plugin key opens which route (sftpgo-hooks key_routes.py), no stack needed beyond
the image:
  docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" sftpgo-hooks python3 /tests/test_key_routes.py"""
import sys, unittest
sys.path.insert(0, "/app")
import key_routes

# What the Drive plugin calls (its src/lib client).
DRIVE = ["GET /project-folder", "GET /project-folders", "GET /drive/shared", "POST /drive/move", "GET /drive/search",
         "GET /drive/shares", "GET /drive/shares/people", "POST /drive/shares", "POST /drive/shares/0123456789ab", "DELETE /drive/shares/0123456789ab"]

class KeyRoutes(unittest.TestCase):
    def test_drive_gets_its_calls(self):
        for call in DRIVE:
            with self.subTest(call=call):
                self.assertTrue(key_routes.allowed("drive-projects", *call.split()))

    def test_anything_else_is_refused(self):
        for call in ("POST /drive/shared", "GET /drive/move", "POST /project-folder", "GET /projects", "GET /drive/shared/x",
                     "GET /admin", "GET /", "DELETE /drive/move", "DELETE /drive/shares", "POST /drive/shares/..", "GET /drive/shares/0123456789ab"):
            with self.subTest(call=call):
                self.assertFalse(key_routes.allowed("drive-projects", *call.split()))

    def test_the_tags_panel_gets_tags_and_nothing_else(self):
        for call in ("GET /drive/tags", "POST /drive/tags", "GET /drive/tags/items", "POST /drive/tags/0123456789ab", "DELETE /drive/tags/0123456789ab"):
            self.assertTrue(key_routes.allowed("tags", *call.split()), call)
        for call in DRIVE + ["POST /drive/tags/apply", "POST /drive/tags/moved", "DELETE /drive/tags", "GET /drive/usage"]:
            self.assertFalse(key_routes.allowed("tags", *call.split()), call)

    def test_only_drives_key_opens_anything(self):
        for purpose in ("", "tasks", "ai", "projects", "unknown"):
            for call in DRIVE:
                with self.subTest(key=purpose, call=call):
                    self.assertFalse(key_routes.allowed(purpose, *call.split()))

if __name__ == "__main__":
    unittest.main()
