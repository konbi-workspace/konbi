"""Which plugin key opens which route (sftpgo-hooks key_routes.py), no stack needed beyond
the image:
  docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" sftpgo-hooks python3 /tests/test_key_routes.py"""
import sys, unittest
sys.path.insert(0, "/app")
import key_routes

# What each plugin calls (its src/lib client).
CALLS = {
    "tasks": ["GET /caldav/tokens", "POST /caldav/tokens", "DELETE /caldav/tokens/12", "GET /mail-prefs", "PUT /mail-prefs",
              "GET /projects", "POST /ai/task-draft"],
    "ai": ["GET /sort-prefs", "PUT /sort-prefs", "POST /ai/event-draft"],
    "drive-projects": ["GET /project-folder", "GET /project-folders", "GET /drive/shared", "POST /drive/move"],
    "projects": ["GET /projects", "POST /projects", "GET /projects/folders", "POST /projects/adopt", "GET /projects/villa",
                 "GET /projects/villa/cover", "GET /projects/villa/photos", "GET /projects/villa/photos/ab-12", "GET /projects/villa/chat",
                 "GET /projects/villa/summary", "POST /projects/villa/summary", "PUT /projects/villa/members", "PUT /projects/villa/contacts",
                 "PUT /projects/villa/settings", "PUT /projects/villa/status", "GET /project-folder", "POST /project-folder",
                 "GET /project-folders", "GET /project-covers", "GET /people", "GET /linking", "PUT /linking"],
}
EVERY = sorted({call for calls in CALLS.values() for call in calls})

class KeyRoutes(unittest.TestCase):
    def test_each_plugin_gets_its_calls_and_no_other(self):
        for purpose, calls in CALLS.items():
            for call in EVERY:
                with self.subTest(key=purpose, call=call):
                    self.assertEqual(key_routes.allowed(purpose, *call.split()), call in calls)

    def test_every_purpose_is_listed(self):
        self.assertEqual(set(key_routes.ROUTES), set(CALLS))

    def test_anything_else_is_refused(self):
        for purpose in [*CALLS, "", "unknown"]:
            for call in ("DELETE /projects", "DELETE /projects/villa", "PUT /projects/villa", "GET /projects/villa/members",
                         "GET /projects/villa/summary/x", "GET /projects//cover", "GET /caldav/tokens/", "DELETE /caldav/tokens/abc",
                         "GET /admin", "GET /", "PATCH /sort-prefs"):
                with self.subTest(key=purpose, call=call):
                    self.assertFalse(key_routes.allowed(purpose, *call.split()))

if __name__ == "__main__":
    unittest.main()
