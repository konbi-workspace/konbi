"""Bullets' space service (sftpgo-hooks bullets.py), with SilverBullet faked:
  docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" sftpgo-hooks python3 /tests/test_bullets.py"""
import http.client, json, os, sys, tempfile, threading, unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
sys.path.insert(0, "/app")
os.environ["BULLETS_ADMIN_PASSWORD"] = "a-long-enough-password"
HOMES = tempfile.mkdtemp()
os.environ["BULLETS_HOMES"] = HOMES
for user in ("alice", "test.quota"): os.mkdir(os.path.join(HOMES, user))
import bullets


class FakeSB(BaseHTTPRequestHandler):
    """SilverBullet's setup and dashboard API, as bullets.py uses them."""
    configured = False
    spaces = {}
    server = {}
    calls = []
    def log_message(self, *a): pass
    def reply(self, code, body=None):
        raw = json.dumps(body).encode() if body is not None else b""
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        if self.path.endswith("/login") and code == 200: self.send_header("Set-Cookie", "sb=1; Path=/")
        self.end_headers(); self.wfile.write(raw)
    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n)) if n else None
    def do_GET(self):
        FakeSB.calls.append(("GET", self.path))
        if self.path == "/.setup/api/status": return self.reply(404 if FakeSB.configured else 200, {"root": "/data"})
        if self.path == "/.dashboard/api/admin/spaces":
            if "sb=1" not in (self.headers.get("Cookie") or ""): return self.reply(401, {})
            return self.reply(200, FakeSB.spaces)
        self.reply(404)
    def do_POST(self):
        b = self.body(); FakeSB.calls.append(("POST", self.path, b))
        if self.path == "/.setup/api/complete":
            if FakeSB.configured: return self.reply(400, {"errors": [{"message": "this server is already configured"}]})
            FakeSB.configured = True
            sp = b["space"]
            FakeSB.spaces["s0"] = {"name": sp["name"], "folder": sp["folder"], "binding": {"prefix": sp["prefix"]}, "access": "none"}
            return self.reply(200, {"status": "ok"})
        if self.path == "/.dashboard/api/login":
            ok = b == {"username": "konbi-admin", "password": "a-long-enough-password"}
            return self.reply(200 if ok else 401, {"status": "ok" if ok else "error"})
        if self.path == "/.dashboard/api/admin/spaces":
            sid = f"s{len(FakeSB.spaces)}"; FakeSB.spaces[sid] = b
            return self.reply(200, {"id": sid, "starterContent": "applied"})
        self.reply(404)
    def do_PUT(self):
        b = self.body(); FakeSB.calls.append(("PUT", self.path, b))
        if self.path == "/.dashboard/api/admin/server-config": FakeSB.server.update(b); return self.reply(200, FakeSB.server)
        self.reply(404)
    def do_PATCH(self):
        b = self.body(); FakeSB.calls.append(("PATCH", self.path, b))
        sid = self.path.rsplit("/", 1)[1]
        if sid in FakeSB.spaces: FakeSB.spaces[sid].update(b); return self.reply(200, FakeSB.spaces[sid])
        self.reply(404)


class BulletsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sb = ThreadingHTTPServer(("127.0.0.1", 0), FakeSB)
        threading.Thread(target=cls.sb.serve_forever, daemon=True).start()
        bullets.sb = bullets.SilverBullet(f"http://127.0.0.1:{cls.sb.server_port}", "a-long-enough-password")
        cls.svc = ThreadingHTTPServer(("127.0.0.1", 0), bullets.Handler)
        threading.Thread(target=cls.svc.serve_forever, daemon=True).start()

    def ensure(self, user, path="/ensure"):
        c = http.client.HTTPConnection("127.0.0.1", self.svc.server_port, timeout=30)
        c.request("GET", path, headers={"Remote-User": user} if user is not None else {})
        return c.getresponse().status

    def test_1_first_person_runs_setup_then_others_get_a_space(self):
        self.assertEqual(self.ensure("alice"), 200)
        alice = FakeSB.spaces["s0"]
        self.assertEqual(alice["folder"], "/drive/alice/Bullets")
        self.assertEqual(alice["access"], "write")            # Caddy is the gate, not SilverBullet
        self.assertIn("--ui-accent-color", alice["headHtml"])
        self.assertEqual(FakeSB.server, {"runtimeApi": False, "mcp": False, "serverName": "Bullets"})
        self.assertEqual(self.ensure("test.quota"), 200)
        made = [c for c in FakeSB.calls if c[0] == "POST" and c[1] == "/.dashboard/api/admin/spaces"]
        self.assertEqual(len(made), 1)
        self.assertEqual(made[0][2]["binding"], {"prefix": "/test.quota"})
        self.assertEqual(made[0][2]["folder"], "/drive/test.quota/Bullets")

    def test_2_a_known_space_is_not_made_again(self):
        before = len(FakeSB.calls)
        self.assertEqual(self.ensure("alice"), 200)
        self.assertEqual(self.ensure("test.quota"), 200)
        self.assertEqual(len(FakeSB.calls), before)

    def test_3_no_drive_or_odd_name_is_refused(self):
        for user in ("bob", "../alice", "Alice", "", None, "a/b"):
            self.assertEqual(self.ensure(user), 403, user)
        self.assertEqual(self.ensure("alice", "/other"), 404)


if __name__ == "__main__":
    unittest.main(verbosity=2)
