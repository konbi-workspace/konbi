"""What port 8004 answers while Tasks, Projects or AI is off. Unit tests:
  docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" sftpgo-hooks python3 /tests/test_optional.py"""
import http.client, json, os, sys, threading, unittest
from http.server import ThreadingHTTPServer
from unittest import mock
sys.path.insert(0, "/app")
import caldav_tokens as ct, provision

class Off(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), ct.Handler)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls): cls.server.shutdown(); cls.server.server_close()

    def ask(self, purpose, method, path, body=None):
        env = {k: v for k, v in os.environ.items() if k not in ("PROJECTS_APP", "OLLAMA_URL", "VIKUNJA_URL")}
        with mock.patch.dict(os.environ, env, clear=True), mock.patch.object(ct, "_holder", lambda header: ("alice", purpose)), \
             mock.patch.object(ct.Handler, "log_message", lambda *a: None):
            c = http.client.HTTPConnection(*self.server.server_address, timeout=10)
            c.request(method, path, None if body is None else json.dumps(body))
            r = c.getresponse(); raw = r.read(); c.close()
        return r.status, json.loads(raw) if raw else None

    def test_there_are_no_projects(self):
        self.assertEqual(self.ask("tasks", "GET", "/projects"), (200, []))
        self.assertEqual(self.ask("drive-projects", "GET", "/project-folders"), (200, []))           # Drive's save dialog
        self.assertEqual(self.ask("drive-projects", "GET", "/project-folder?path=%2Fa"), (200, {}))  # no project button

    def test_nothing_of_projects_can_be_done(self):
        for method, path in (("POST", "/projects"), ("POST", "/project-folder"), ("GET", "/projects/x"), ("GET", "/linking")):
            self.assertEqual(self.ask("projects", method, path, {})[0], 404, path)

    def test_a_key_still_opens_only_its_routes(self):
        self.assertEqual(self.ask("tasks", "GET", "/project-folders")[0], 403)

    def test_no_model_is_asked(self):
        self.assertEqual(self.ask("tasks", "POST", "/ai/task-draft", {})[0], 501)
        self.assertEqual(self.ask("ai", "POST", "/ai/event-draft", {})[0], 501)
        self.assertEqual(self.ask("ai", "GET", "/sort-prefs")[0], 501)
        self.assertEqual(self.ask("ai", "PUT", "/sort-prefs", {"sort": True})[0], 501)

    def test_no_task_password_or_task_mail_setting(self):
        for method, path in (("GET", "/caldav/tokens"), ("POST", "/caldav/tokens"), ("DELETE", "/caldav/tokens/1"), ("GET", "/mail-prefs"), ("PUT", "/mail-prefs")):
            self.assertEqual(self.ask("tasks", method, path, {})[0], 404, path)

    def test_the_other_plugins_still_get_their_keys(self):
        env = {k: v for k, v in os.environ.items() if k != "VIKUNJA_URL"}
        with mock.patch.dict(os.environ, env, clear=True):
            got = set(provision.backends())
        self.assertTrue({"drive/sftpgo", "drive/projects", "ai/service", "projects/service"} <= got, got)
        self.assertFalse({"tasks/vikunja", "tasks/caldav"} & got)

if __name__ == "__main__":
    unittest.main()
