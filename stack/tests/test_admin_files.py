"""Home > Administration > File server (sftpgo-hooks admin_files.py), with SFTPGo faked:
  docker run --rm -v "$PWD/sftpgo-hooks:/app:ro" -v "$PWD/tests:/tests:ro" python:3-alpine python3 -I /tests/test_admin_files.py"""
import socket, sys, threading, unittest
sys.path.insert(0, "/app")
import admin_files as files

NET = {"name": "net-lip-1a2b3c4d", "description": "Network folder of lip", "users": ["lip"], "used_quota_size": 0,
       "filesystem": {"provider": 5, "sftpconfig": {"endpoint": "127.0.0.1:1", "username": "lip"}}}
SHARED = {"name": "group-konbi", "description": "Shared folder of the LLDAP group konbi", "users": ["lip", "ada"], "used_quota_size": 2048, "filesystem": {"provider": 0}}

class Fake:
    def __init__(self): self.seen = []
    def __call__(self, method, path, body=None):
        self.seen.append((method, path))
        if path == "/api/v2/connections": return [{"connection_id": "SFTP_1", "username": "lip", "protocol": "SFTP", "connection_time": 1797300000000,
                                                   "last_activity": 1797300060000, "remote_address": "1.2.3.4:5555",
                                                   "active_transfers": [{"operation_type": "upload", "path": "/a.pdf", "size": 10}]}]
        if path.startswith("/api/v2/users?"): return [] if "offset=0" not in path else [
            {"username": "ada", "used_quota_size": 10, "quota_size": 100, "status": 1, "virtual_folders": [{"name": "net-lip-1a2b3c4d", "virtual_path": "/vostro1"}]}, {"username": "lip", "used_quota_size": 50, "quota_size": 0, "status": 1}]
        if path.startswith("/api/v2/folders?"): return [] if "offset=0" not in path else [SHARED, NET]
        if path == "/api/v2/folders/net-lip-1a2b3c4d": return NET
        if path == "/api/v2/folders/group-konbi": return SHARED
        if path == "/api/v2/defender/hosts": return [{"id": "31", "ip": "1.1.1.1", "score": 3}, {"id": "32", "ip": "2.2.2.2", "score": 15, "ban_time": "2026-12-15T07:00:00Z"}]
        if method == "DELETE": return None
        raise AssertionError(path)

def listener(greet):
    """A local server that sends `greet` (or nothing) once connected; returns host:port."""
    srv = socket.socket(); srv.bind(("127.0.0.1", 0)); srv.listen(1)
    def serve():
        c, _ = srv.accept()
        if greet: c.sendall(greet)
        threading.Event().wait(2); c.close(); srv.close()
    threading.Thread(target=serve, daemon=True).start()
    return f"127.0.0.1:{srv.getsockname()[1]}"

class FilesTest(unittest.TestCase):
    def test_connections_and_cutting_off(self):
        f = Fake()
        c = files.route("GET", ["connections"], dict, f)[0]
        self.assertEqual((c["user"], c["protocol"], c["since"], c["transfers"]), ("lip", "SFTP", "2026-12-15T02:00:00Z", [{"kind": "upload", "path": "/a.pdf", "size": 10}]))
        files.route("DELETE", ["connections", "SFTP_1"], dict, f)
        self.assertEqual(f.seen[-1], ("DELETE", "/api/v2/connections/SFTP_1"))

    def test_space_biggest_first(self):
        self.assertEqual([(u["user"], u["used"], u["limit"]) for u in files.space(Fake())], [("lip", 50, 0), ("ada", 10, 100)])

    def test_folders_split(self):
        got = files.folders(Fake())
        self.assertEqual([f["name"] for f in got["shared"]], ["group-konbi"])
        self.assertEqual((got["network"][0]["endpoint"], got["network"][0]["title"]), ("127.0.0.1:1", "vostro1"))
        self.assertEqual(got["shared"][0]["title"], "Shared folder of the LLDAP group konbi")

    def test_greeting_tells_a_silent_tunnel_from_a_server(self):
        self.assertTrue(files.greeting(listener(b"SSH-2.0-SFTPGo\r\n"), seconds=2)["ok"])
        self.assertEqual(files.greeting(listener(b""), seconds=1), {"ok": False, "why": "silent"})
        self.assertEqual(files.greeting("127.0.0.1:1", seconds=1)["why"], "refused")
        self.assertEqual(files.greeting("nonsense")["why"], "bad address")

    def test_only_network_folders_are_tested(self):
        f = Fake()
        self.assertEqual(files.route("POST", ["folders", "net-lip-1a2b3c4d", "test"], dict, f, probe=lambda e: {"ok": True, "endpoint": e}),
                         {"ok": True, "endpoint": "127.0.0.1:1"})
        with self.assertRaises(files.Error): files.route("POST", ["folders", "group-konbi", "test"], dict, f)

    def test_blocked_banned_first_and_unblock(self):
        f = Fake()
        self.assertEqual([h["ip"] for h in files.blocked(f)], ["2.2.2.2", "1.1.1.1"])
        files.route("DELETE", ["blocked", "32"], dict, f)
        self.assertEqual(f.seen[-1], ("DELETE", "/api/v2/defender/hosts/32"))
        with self.assertRaises(files.Error): files.unblock("../x", f)

    def test_unknown_paths(self):
        for m, p in (("GET", ["nothing"]), ("PUT", ["space"]), ("GET", ["connections", "x"])):
            with self.assertRaises(files.Error): files.route(m, p, dict, Fake())

if __name__ == "__main__":
    unittest.main(verbosity=2)
