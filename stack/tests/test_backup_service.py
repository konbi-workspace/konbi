"""backup-service's rules, with a Zerobyte and a directory that only pretend.
Usage: python3 -I tests/test_backup_service.py"""
import hashlib, hmac, json, os, sys, tempfile, threading, time, unittest, urllib.error, urllib.request
from http.server import ThreadingHTTPServer
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "backup-service"))
import service as bs

SECRET = b"s" * 40

class FakeZerobyte:
    password = "p" * 40
    def __init__(self): self.repos, self.plans, self.calls, self.refuse, self.n, self.size = [], [], [], False, 0, 5
    def volume(self): return {"shortId": "vol", "name": "konbi"}
    def repository(self): return self.repos[0] if self.repos else None
    def schedule(self): return self.plans[0] if self.plans else None
    def call(self, method, path, body=None, limit=None):
        self.calls.append((method, path.split("?")[0]))
        if (method, path) == ("POST", "/repositories"):
            if self.refuse: raise bs.Failed(500, "cannot reach it")
            self.n += 1
            self.repos.append({"shortId": f"r{self.n}", "config": body["config"], "status": "healthy"})
            return {"repository": self.repos[-1]}
        if method == "DELETE" and path.startswith("/repositories/"): self.repos = [r for r in self.repos if r["shortId"] != path.split("/")[-1]]
        elif method == "DELETE": self.plans = []
        elif (method, path) == ("POST", "/backups"): self.plans = [{"shortId": "sch", "lastBackupStatus": None, "nextBackupAt": 1, **body}]
        elif method == "PATCH": self.plans[0].update(body)
        elif path.endswith("/run"): pass
        elif "/snapshots?" in path: return [{"short_id": "abcdef12", "time": 2, "size": 9}]
        elif "/files" in path: return {"files": [{"name": "export", "path": "/export", "type": "dir"}, {"name": "a", "path": "/export/a", "type": "file", "size": 1}]}
        elif "/dump" in path: return b"x" * min(self.size, limit + 1)
        elif path == "/system/restic-password": return "f" * 64 + "\n"

class FakeDirectory:
    def admin(self, person): return person == "ada"
    def by_mail(self, address): return address.split("@")[0]

SFTP = {"kind": "sftp", "host": "nas.example.test", "port": 22, "user": "bk", "path": "konbi", "hostKey": "nas.example.test ssh-ed25519 AAAAC3Nz"}
S3 = {"kind": "s3", "endpoint": "https://s3.example.test", "bucket": "konbi", "accessKeyId": "id", "secretAccessKey": "secret"}

class Test(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.status = os.path.join(self.tmp.name, "STATUS")
        with open(self.status, "w") as f: f.write("ok 2026-12-10T03:00:00Z\n")
        self.zb = FakeZerobyte()
        self.b = bs.Backups(self.zb, bs.State(os.path.join(self.tmp.name, "s.json")), FakeDirectory(), self.status)
        self.b.state.ssh_key = lambda: ["PRIVATE", "ssh-ed25519 AAAA konbi-backups"]     # no cryptography here
        self.servers = []
        for handler in (bs.api_handler(self.b), bs.provision_handler(self.b, SECRET, "http://backup-service:8000")):
            handler.log_message = lambda *a: None
            s = ThreadingHTTPServer(("127.0.0.1", 0), handler)
            threading.Thread(target=s.serve_forever, daemon=True).start()
            self.servers.append(s)

    def tearDown(self):
        for s in self.servers: s.shutdown(); s.server_close()
        self.tmp.cleanup()

    def req(self, server, method, path, body=None, headers={}):
        url = f"http://127.0.0.1:{self.servers[server].server_port}{path}"
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data=body, method=method, headers=headers), timeout=10) as r:
                raw = r.read(); return r.status, json.loads(raw) if r.headers["Content-Type"] == "application/json" else raw
        except urllib.error.HTTPError as e:
            return e.code, json.load(e)

    def provision(self, username, secret=SECRET):
        body = json.dumps({"pluginId": "backup", "credentialId": "service", "username": username, "ts": time.time()}).encode()
        return self.req(1, "POST", "/provision", body, {"X-Provision-Signature": hmac.new(secret, body, hashlib.sha256).hexdigest()})

    def api(self, method, path, body=None, key=None):
        key = key or self.provision("ada")[1]["secret"]
        return self.req(0, method, path, None if body is None else json.dumps(body).encode(), {"Authorization": "Bearer " + key})

    def test_only_administrators(self):
        self.assertEqual(self.provision("bo")[0], 403)
        self.assertEqual(self.provision("ada", secret=b"x" * 40)[0], 401)
        self.assertEqual(self.api("GET", "/me", key="nothing")[0], 401)
        key = self.provision("ada")[1]["secret"]
        self.b.directory = type("Gone", (FakeDirectory,), {"admin": lambda s, p: False})()
        self.assertEqual(self.api("GET", "/me", key=key)[0], 403)

    def test_a_destination_brings_a_nightly_schedule(self):
        self.assertIsNone(self.api("GET", "/me")[1]["destination"])
        self.assertEqual(self.api("PUT", "/destination", SFTP)[0], 200)
        me = self.api("GET", "/me")[1]
        self.assertEqual(me["destination"], {"kind": "sftp", "where": "bk@nas.example.test:konbi", "healthy": True})
        self.assertEqual((me["schedule"]["hour"], me["schedule"]["daily"], me["schedule"]["monthly"]), (4, 7, 6))
        self.assertEqual(self.zb.repos[0]["config"]["skipHostKeyCheck"], False)
        self.assertNotIn("secret", json.dumps(me).lower())

    def test_a_refused_destination_changes_nothing_and_a_new_one_replaces(self):
        self.api("PUT", "/destination", SFTP)
        self.api("PUT", "/schedule", {"hour": 2, "minute": 15, "enabled": True, "daily": 3, "weekly": 0, "monthly": 0})
        self.zb.refuse = True
        self.assertEqual(self.api("PUT", "/destination", S3)[0], 409)
        self.assertEqual([r["config"]["backend"] for r in self.zb.repos], ["sftp"])
        self.assertEqual(len(self.zb.plans), 1)
        self.zb.refuse = False
        self.assertEqual(self.api("PUT", "/destination", S3)[0], 200)
        self.assertEqual([r["config"]["backend"] for r in self.zb.repos], ["s3"])
        self.assertEqual(self.api("GET", "/me")[1]["schedule"]["hour"], 2)       # kept

    def test_bad_values_are_refused(self):
        for bad in ({**SFTP, "host": "-oProxyCommand=x"}, {**SFTP, "port": 0}, {**SFTP, "user": "a b"}, {**S3, "endpoint": "file:///etc"}, {"kind": "local", "path": "/"}):
            self.assertEqual(self.api("PUT", "/destination", bad)[0], 400, bad)
        self.assertEqual(self.api("PUT", "/schedule", {"hour": 24, "minute": 0, "daily": 1, "weekly": 0, "monthly": 0})[0], 400)
        self.assertEqual(self.zb.repos, [])

    def test_backing_up_needs_a_destination_and_a_good_export(self):
        self.assertEqual(self.api("POST", "/run")[1], {"error": "no destination"})
        self.api("PUT", "/destination", SFTP)
        self.assertEqual(self.api("POST", "/run")[0], 200)
        with open(self.status, "w") as f: f.write("failed: disk full\n")
        self.assertEqual(self.api("POST", "/run")[1], {"error": "nothing prepared"})
        self.assertEqual(self.api("GET", "/me")[1]["prepared"], {"ok": False, "at": None})

    def test_files_stay_inside_the_export(self):
        self.api("PUT", "/destination", SFTP)
        self.assertEqual([f["name"] for f in self.api("GET", "/snapshots/abcdef12/files")[1]["files"]], ["a"])
        self.assertEqual(self.api("GET", "/snapshots/abcdef12/file?path=/export/a"), (200, b"xxxxx"))
        for path in ("/etc/passwd", "/export/../etc", "/exportx"):
            self.assertEqual(self.api("GET", "/snapshots/abcdef12/file?path=" + path)[0], 400, path)
        self.zb.size = bs.MAX_FILE + 10
        self.assertEqual(self.api("GET", "/snapshots/abcdef12/file?path=/export/a")[0], 413)

    def test_the_recovery_key_is_remembered_as_saved(self):
        self.assertFalse(self.api("GET", "/me")[1]["recoverySaved"])
        self.assertEqual(self.api("POST", "/recovery-key")[1], {"key": "f" * 64})
        self.assertTrue(self.api("GET", "/me")[1]["recoverySaved"])

if __name__ == "__main__":
    unittest.main()
