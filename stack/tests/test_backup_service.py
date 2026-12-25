"""backup-service's rules, with a Zerobyte, a directory and a mail server that only pretend.
Usage: python3 -I tests/test_backup_service.py"""
import filecmp, hashlib, hmac, json, os, sys, tempfile, threading, time, unittest, urllib.error, urllib.request
from datetime import datetime, timezone
from http.server import ThreadingHTTPServer
from unittest import mock
STACK = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(STACK, "backup-service"))
import export, notify, signature, service as bs

SECRET = b"s" * 40

class FakeZerobyte:
    def __init__(self): self.repos, self.plans, self.refuse, self.n, self.size, self.missing = {}, {}, False, 0, 5, set()
    def ensure(self): pass
    def volume(self): return {"shortId": "vol", "name": "konbi"}
    def has(self, path): return path not in self.missing
    def call(self, method, path, body=None, limit=None):
        parts = path.split("?")[0].strip("/").split("/")
        if (method, path) == ("POST", "/repositories"):
            if self.refuse: raise bs.Failed(500, "cannot reach it")
            self.n += 1; self.repos[f"r{self.n}"] = body["config"]; return {"repository": {"shortId": f"r{self.n}"}}
        if (method, path) == ("POST", "/backups"):
            self.n += 1; self.plans[f"s{self.n}"] = {"shortId": f"s{self.n}", "lastBackupStatus": None, "runs": 0, **body}; return self.plans[f"s{self.n}"]
        if parts[0] == "backups":
            if method == "DELETE": del self.plans[parts[1]]
            elif method == "PATCH": self.plans[parts[1]].update(body)
            elif path.endswith("/run"): self.plans[parts[1]].update(runs=self.plans[parts[1]]["runs"] + 1, lastBackupStatus="success")
            else: return self.plans[parts[1]]
        elif method == "DELETE": del self.repos[parts[1]]
        elif parts[-1] == "snapshots": return [{"short_id": "abcdef12", "time": 2, "size": 9}]
        elif parts[-1] == "files":
            asked = urllib.parse.unquote(path.split("path=")[1])
            return {"files": [{"name": "x", "path": asked, "type": "dir"}, {"name": "a", "path": asked + "/a", "type": "file", "size": 1}]}
        elif parts[-1] == "dump": return b"x" * min(self.size, limit + 1)

class FakeDirectory:
    team = {"ada", "alice", "bob"}
    def admin(self, person): return person == "ada"
    def member(self, person): return person in self.team
    def mail(self, person): return person + "@example.test"
    def by_mail(self, address): return address.split("@")[0]
    def admin_mails(self): return ["ada@example.test"]

SFTP = {"kind": "sftp", "host": "93.184.216.34", "port": 22, "user": "bk", "path": "konbi", "hostKey": "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAA"}
S3 = {"kind": "s3", "endpoint": "https://93.184.216.34", "bucket": "konbi", "accessKeyId": "id", "secretAccessKey": "secret"}

class Test(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.status = os.path.join(self.tmp.name, "STATUS")
        with open(self.status, "w") as f: f.write("ok 2026-12-10T03:00:00Z\n")
        self.zb = FakeZerobyte()
        self.b = bs.Backups(self.zb, bs.State(os.path.join(self.tmp.name, "s.json")), FakeDirectory(), self.status, None,
                            os.path.join(self.tmp.name, "people"), lambda address: {"photos": "/files/immich-data/upload/1"}, ["nas.lan"])
        self.b.state.ssh_key = lambda name: [f"PRIVATE {name}", f"ssh-ed25519 {name}"]     # no cryptography here
        self.read, export.person = export.person, lambda server, address, folder: []
        self.servers = []
        for handler in (bs.api_handler(self.b), bs.provision_handler(self.b, SECRET, "http://backup-service:8000")):
            handler.log_message = lambda *a: None
            s = ThreadingHTTPServer(("127.0.0.1", 0), handler)
            threading.Thread(target=s.serve_forever, daemon=True).start()
            self.servers.append(s)

    def tearDown(self):
        export.person = self.read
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

    def api(self, method, path, body=None, who="alice", key=None):
        key = key or self.provision(who)[1]["secret"]
        return self.req(0, method, path, None if body is None else json.dumps(body).encode(), {"Authorization": "Bearer " + key})

    def done(self):
        while not self.b.queue.empty(): self.b.work(self.b.queue.get(), wait=lambda s: None)

    def test_a_mail_follows_each_backup_success_or_not(self):
        sent = []
        self.b.notify = lambda to, subject, text, lang: sent.append((to, subject, text))
        self.api("GET", "/me?lang=fr")
        self.api("PUT", "/destination", SFTP)
        self.api("POST", "/run", {}); self.done()
        self.assertEqual((sent[-1][0], sent[-1][1]), ("alice@example.test", "Sauvegarde réussie (konbi)"))
        plan = next(iter(self.zb.plans.values()))
        plan.update(lastBackupStatus="error", lastBackupError="no route to host")
        call = self.zb.call
        self.zb.call = lambda method, path, body=None, limit=None: None if path.endswith("/run") else call(method, path, body, limit)
        self.api("POST", "/run", {}); self.done()
        self.assertEqual(sent[-1][1], "Échec de la sauvegarde (konbi)")
        self.assertIn("no route to host", sent[-1][2])
        self.zb.call = call
        with open(self.status, "w") as f: f.write("failed: pg_dumpall\n")
        self.api("PUT", "/destination?scope=server", SFTP, who="ada")
        self.b.enqueue("server"); self.done()
        self.assertEqual((sent[-1][0], sent[-1][1]), ("ada@example.test", "Backup of old data (konbi)"))

    def test_the_mail_is_signed_like_the_others(self):
        sent = []
        env = {"MAILER_USER": "no-reply@example.test", "MAILER_PASSWORD": "x", "KONBI_WEBMAIL_URL": "https://mail.example.test"}
        with mock.patch.dict(os.environ, env), mock.patch.object(notify.smtplib, "SMTP_SSL") as smtp:
            smtp.return_value.__enter__.return_value.send_message.side_effect = sent.append
            notify.mailer()("alice@example.test", "Sauvegarde réussie (konbi)", "La sauvegarde a réussi.\n", "fr")
        plain, page = [sent[0].get_body((kind,)).get_content() for kind in ("plain", "html")]
        self.assertIn("\n-- \nkonbi · Sauvegardes\nMessage automatique · mail.example.test\n", plain)
        self.assertIn("cid:" + signature.CID, page)
        self.assertIn(f"<{signature.CID}>", [part["Content-ID"] for part in sent[0].walk()])

    def test_the_signature_is_the_one_of_the_accounts_mails(self):
        for name in ("signature.py", "brand.py"):
            files = [os.path.join(STACK, folder, name) for folder in ("backup-service", "sftpgo-hooks")]
            self.assertTrue(filecmp.cmp(*files, shallow=False), f"{name}: the two copies differ")

    def test_a_mail_that_cannot_be_sent_changes_nothing(self):
        def refuse(*a): raise OSError("down")
        self.b.notify = refuse
        self.api("PUT", "/destination", SFTP)
        self.api("POST", "/run", {}); self.done()
        self.assertEqual(self.api("GET", "/me")[1]["status"], "success")

    def test_the_team_only_and_the_whole_server_for_administrators(self):
        self.assertEqual(self.provision("eve")[0], 403)
        self.assertEqual(self.provision("alice", secret=b"x" * 40)[0], 401)
        self.assertEqual(self.api("GET", "/me", key="nothing")[0], 401)
        self.assertEqual(self.api("GET", "/me")[1]["admin"], False)
        for method, path, body in (("GET", "/me", None), ("GET", "/ssh-key", None), ("PUT", "/destination", SFTP), ("POST", "/run", {}), ("POST", "/recovery-key", {})):
            self.assertEqual(self.api(method, path + "?scope=server", body)[0], 403, path)
        self.assertEqual(self.api("GET", "/me?scope=p-bob")[0], 400)
        self.assertEqual(self.api("GET", "/me?scope=server", who="ada")[0], 200)

    def test_each_has_their_own_destination_password_and_key(self):
        for who in ("alice", "bob"): self.assertEqual(self.api("PUT", "/destination", SFTP, who=who)[0], 200)
        a, b = self.zb.repos.values()
        self.assertNotEqual(a["customPassword"], b["customPassword"])
        self.assertEqual((a["privateKey"], b["privateKey"]), ("PRIVATE p-alice", "PRIVATE p-bob"))
        self.assertEqual(self.api("POST", "/recovery-key", {}, who="bob")[1]["key"], b["customPassword"])
        self.assertEqual([p["includePaths"] for p in self.zb.plans.values()], [["/people/alice"], ["/people/bob"]])
        self.assertNotIn("PRIVATE", json.dumps(self.api("GET", "/me")[1]))

    def test_private_addresses_are_for_administrators_and_named_hosts(self):
        for bad in ({**SFTP, "host": "127.0.0.1"}, {**SFTP, "host": "10.0.0.2"}, {**SFTP, "host": "localhost"}, {**S3, "endpoint": "https://172.17.0.1"}):
            self.assertEqual(self.api("PUT", "/destination", bad)[0], 403, bad)
        self.assertEqual(self.api("PUT", "/destination", {**S3, "endpoint": "http://93.184.216.34"})[0], 400)
        self.assertEqual(self.api("PUT", "/destination", {**SFTP, "host": "10.0.0.2"}, who="ada")[0], 200)
        self.assertEqual(bs.resolve("127.0.0.1", False, {"127.0.0.1"}), "127.0.0.1")
        for bad in ({**SFTP, "host": "-oProxyCommand=x"}, {**SFTP, "port": 0}, {**SFTP, "user": "a b"}, {**SFTP, "hostKey": "x y\nz"},
                    {**S3, "endpoint": "file:///etc"}, {"kind": "local", "path": "/"}):
            self.assertEqual(self.api("PUT", "/destination", bad)[0], 400, bad)

    def test_a_refused_destination_changes_nothing_and_a_new_one_replaces(self):
        self.api("PUT", "/destination", SFTP)
        self.zb.refuse = True
        self.assertEqual(self.api("PUT", "/destination", S3)[0], 409)
        self.assertEqual([r["backend"] for r in self.zb.repos.values()], ["sftp"])
        self.zb.refuse = False
        self.assertEqual(self.api("PUT", "/destination", S3)[0], 200)
        self.assertEqual([r["backend"] for r in self.zb.repos.values()], ["s3"])
        self.assertEqual(len(self.zb.plans), 1)

    def test_a_run_takes_the_persons_own_folders_that_exist(self):
        self.assertEqual(self.api("POST", "/run", {})[1], {"error": "no destination"})
        self.api("PUT", "/destination", SFTP)
        self.zb.missing = {"/people/alice/calendars"}
        self.assertEqual(self.api("POST", "/run", {})[0], 200)
        self.done()
        plan = next(iter(self.zb.plans.values()))
        self.assertEqual(sorted(plan["includePaths"]), ["/files/immich-data/upload/1", "/files/sftpgo-data/data/alice", "/people/alice/contacts", "/people/alice/mail"])
        self.assertEqual(plan["runs"], 1)
        self.assertIsNone(self.api("GET", "/me")[1]["running"])

    def test_what_cannot_be_read_is_said(self):
        export.person = lambda server, address, folder: ["mail"]
        self.api("PUT", "/destination", SFTP); self.api("POST", "/run", {}); self.done()
        self.assertEqual(self.api("GET", "/me")[1]["missed"], ["mail"])

    def test_someone_who_left_the_team_is_no_longer_copied(self):
        self.api("PUT", "/destination", SFTP)
        os.makedirs(os.path.join(self.b.people, "alice", "mail"))
        self.b.directory = type("Gone", (FakeDirectory,), {"team": set()})()
        self.b.enqueue("p-alice"); self.done()
        self.assertFalse(os.path.exists(os.path.join(self.b.people, "alice")))
        self.assertEqual(next(iter(self.zb.plans.values()))["runs"], 0)

    def test_the_server_waits_for_a_good_export(self):
        self.api("PUT", "/destination?scope=server", SFTP, who="ada")
        with open(self.status, "w") as f: f.write("failed: disk full\n")
        self.assertEqual(self.api("POST", "/run?scope=server", {}, who="ada")[1], {"error": "nothing prepared"})

    def test_a_stopped_zerobyte_is_woken_and_waited_for(self):
        import socket
        from http.server import BaseHTTPRequestHandler
        class Ok(BaseHTTPRequestHandler):
            def do_GET(self): self.send_response(200); self.end_headers(); self.wfile.write(b'{"hasUsers": true}')
            def log_message(self, *a): pass
        free = socket.socket(); free.bind(("127.0.0.1", 0)); port = free.getsockname()[1]; free.close()
        wake, bs.WAKE = bs.WAKE, os.path.join(self.tmp.name, "want")
        tries = []
        def wait(seconds):                       # nothing answers until the switch has started it
            tries.append(seconds)
            if len(tries) == 3:
                s = ThreadingHTTPServer(("127.0.0.1", port), Ok)
                threading.Thread(target=s.serve_forever, daemon=True).start()
                self.servers.append(s)
        try:
            status, data = bs.Zerobyte(f"http://127.0.0.1:{port}", "p" * 32).raw("GET", "/api/v1/auth/status", wait=wait)
        finally:
            touched, bs.WAKE = os.path.exists(bs.WAKE), wake
        self.assertEqual((status, len(tries)), (200, 3))
        self.assertTrue(touched)

    def test_due_once_a_day_after_its_time(self):
        self.api("PUT", "/destination", SFTP)
        self.assertEqual(self.api("PUT", "/schedule", {"hour": 5, "minute": 30, "enabled": True, "daily": 3, "weekly": 0, "monthly": 0})[0], 200)
        scope = self.b.state.scope("p-alice")
        at = lambda d, h, m: datetime(2026, 12, d, h, m, tzinfo=timezone.utc)
        scope["since"] = at(10, 12, 0).timestamp()
        self.b.tick(at(11, 5, 29)); self.assertTrue(self.b.queue.empty())
        self.b.tick(at(11, 5, 31)); self.b.tick(at(11, 5, 32))
        self.assertEqual(self.b.queue.qsize(), 1)
        self.assertEqual(self.api("PUT", "/schedule", {"hour": 24, "minute": 0, "daily": 1, "weekly": 0, "monthly": 0})[0], 400)

    def test_files_are_named_by_part_and_stay_in_them(self):
        self.api("PUT", "/destination", SFTP); self.api("POST", "/run", {}); self.done()
        base = "/snapshots/abcdef12"
        self.assertEqual([f["name"] for f in self.api("GET", base + "/files")[1]["files"]], ["calendars", "contacts", "drive", "mail", "photos"])
        self.assertEqual(self.api("GET", base + "/files?path=/drive")[1]["files"][0]["path"], "/drive/a")
        self.assertEqual(self.api("GET", base + "/file?path=/drive/a"), (200, b"xxxxx"))
        for path, code in (("/etc/passwd", 404), ("/drive/../x", 400), ("drive", 400)):
            self.assertEqual(self.api("GET", base + "/file?path=" + path)[0], code, path)
        self.assertEqual(self.api("GET", base + "/files", who="bob")[0], 404)      # bob has no backup: nothing of alice's
        self.zb.size = bs.MAX_FILE + 10
        self.assertEqual(self.api("GET", base + "/file?path=/drive/a")[0], 413)

    def test_names_of_exported_files_stay_in_their_folder(self):
        for bad in ("..", ".", "", "a/b", "../../x", "\x00"):
            name = export.safe(bad)
            self.assertNotIn("/", name); self.assertNotIn(name, ("", ".", ".."))
        folders = export._folders([{"id": "1", "name": "..", "parentId": None}, {"id": "2", "name": "a/b", "parentId": "1"}])
        self.assertEqual(folders, {"1": "_", "2": "_/a b"})

if __name__ == "__main__":
    unittest.main()
