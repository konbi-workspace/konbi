"""The space a person's Drive takes (sftpgo-hooks usage.py, GET /drive/usage), against stand-ins:
  docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" sftpgo-hooks python3 /tests/test_usage.py"""
import sys, tempfile, unittest
from unittest import mock
sys.path.insert(0, "/app")
import admin_quota, connect, key_routes, usage

class Usage(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(); self.addCleanup(folder.cleanup)
        patch = mock.patch.object(admin_quota, "LIMITS", folder.name + "/limits.json"); patch.start(); self.addCleanup(patch.stop)

    def answer(self, status, user):
        return mock.patch.object(connect, "sftpgo", lambda *a: (status, user))

    def test_sftpgos_own_counts(self):
        with self.answer(200, {"used_quota_size": 5, "quota_size": 10, "used_quota_files": 2, "password": "x"}):
            self.assertEqual(usage.of("ada"), {"used": 5, "quota": 10, "files": 2, "max_files": 0})

    def test_photos_where_the_space_is_shared(self):
        admin_quota.write_limit("ada", 10, 7)
        with self.answer(200, {"quota_size": 10}):
            self.assertEqual(usage.of("ada")["photos"], 7)
            self.assertNotIn("photos", usage.of("bob"))

    def test_no_drive_and_a_failing_file_server(self):
        for status, code in ((404, 404), (500, 502)):
            with self.answer(status, None), self.assertRaises(usage.Error) as e: usage.of("ada")
            self.assertEqual(e.exception.status, code)

    def test_the_drive_key_opens_it_for_reading(self):
        self.assertTrue(key_routes.allowed("drive-projects", "GET", "/drive/usage"))
        self.assertFalse(key_routes.allowed("drive-projects", "POST", "/drive/usage"))

if __name__ == "__main__": unittest.main()
