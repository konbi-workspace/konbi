"""import-service's rules, with a Gmail, a mail server, a directory and an imapsync that only pretend.
Usage: python3 -I tests/test_import_service.py   (needs python3-cryptography)"""
import hashlib, hmac, imaplib, json, os, sys, tempfile, threading, time, unittest, urllib.error, urllib.request
from http.server import ThreadingHTTPServer
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "import-service"))
import notify, service as im

SECRET = b"s" * 40
GB = 1024**3

class FakeConn:
    def __init__(self, box): self.box, self.current = box, None
    def list(self):
        return "OK", [b'(\\HasNoChildren) "/" "INBOX"', b'(\\HasChildren \\Noselect) "/" "[Gmail]"', b'(\\All \\HasNoChildren) "/" "[Gmail]/Tous les messages"',
                      b'(\\Drafts) "/" "[Gmail]/Brouillons"', b'(\\Sent) "/" "[Gmail]/Messages envoy&AOk-s"', b'(\\Junk) "/" "[Gmail]/Spam"', b'(\\Trash) "/" "[Gmail]/Corbeille"']
    def select(self, name, readonly=False):
        assert readonly; self.current = name; return "OK", [b"10" if "Tous" in name else b"2"]
    def fetch(self, what, items):
        n = 10 if "Tous" in self.current else 2
        return "OK", [f"{i} (RFC822.SIZE 100)".encode() for i in range(n)]
    def append(self, folder, flags, date, raw): self.box.left.append((folder, raw)); return "OK", []
    def logout(self): pass

class FakeImap:
    def __init__(self, host): self.host, self.port, self.verify, self.refuse, self.down, self.users, self.left = host, 993, True, False, False, [], []
    def connect(self, user, password):
        self.users.append(user)
        if self.down: raise OSError("down")
        if self.refuse: raise im.BadPassword
        return FakeConn(self)

class FakeDirectory:
    team = {"alice", "bob"}
    def member(self, person): return person in self.team
    def mail(self, person): return person + "@example.test"
    def by_mail(self, address): return address.split("@")[0]

FAKE_IMAPSYNC = r'''
import os, sys, time
plan = open(os.environ["HOME"] + "/../plan").read()
open(os.environ["HOME"] + "/../argv", "w").write("\n".join(sys.argv[1:]))
print("Folder     1/4 [INBOX]   -> [Import/x/Inbox]", flush=True)
def copied(n, size, left): print(f"msg INBOX/{n} {{{size}}}   copied to Import/x/Inbox/{n}   1 msgs/s  {left}/10 msgs left", flush=True)
if plan == "ok":
    for i in range(10): copied(i, 100, 9 - i)
    print("Exiting with return value 0 (EX_OK: successful termination)")
elif plan == "cut":
    copied(1, 100, 9)
    print("Err 1/50: [OVERQUOTA] Account exceeded command or bandwidth limits", flush=True); time.sleep(30)
elif plan == "big":
    copied(1, 2400000000, 9); time.sleep(30)
elif plan == "crash":
    sys.exit(6)
elif plan == "errors":
    copied(1, 100, 9)
    print("Exiting with return value 11 (EXIT_WITH_ERRORS)"); sys.exit(11)
elif plan == "slow":
    time.sleep(30)
'''

GOOD = {"address": "Someone@Gmail.com", "password": "abcd efgh ijkl mnop"}

class Test(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.scratch = os.path.join(self.tmp.name, "scratch"); os.mkdir(self.scratch)
        fake = os.path.join(self.tmp.name, "imapsync.py")
        open(fake, "w").write(FAKE_IMAPSYNC)
        self.gmail, self.stalwart, self.now, self.space = FakeImap("imap.gmail.test"), FakeImap("stalwart.test"), 1_000_000.0, 100 * GB
        self.path = os.path.join(self.tmp.name, "s.json")
        self.make = lambda: im.Imports(im.State(self.path, b"k" * 40), FakeDirectory(), self.gmail, self.stalwart, "import-writer@example.test",
                                       "writer-secret", self.scratch, lambda: self.space, (sys.executable, fake), lambda: self.now)
        self.i = self.make()
        self.plan("ok")

    def tearDown(self): self.tmp.cleanup()
    def plan(self, what): open(os.path.join(self.scratch, "plan"), "w").write(what)
    def job(self, person="alice"): return self.i.state.data["jobs"][person]
    def run_once(self, person="alice"):
        self.assertEqual(self.i.next_due(), person); self.i.work(person)

    def test_folders_are_found_by_use_whatever_the_language(self):
        self.assertEqual(im.folders_of(FakeConn(None)), [("INBOX", "Inbox"), ("[Gmail]/Messages envoy&AOk-s", "Sent"), ("[Gmail]/Brouillons", "Drafts"), ("[Gmail]/Tous les messages", "All Mail")])

    def test_check_counts_all_mail_once(self):
        found = self.i.look("alice", "a@gmail.com", "abcdefgh")
        self.assertEqual((found["messages"], found["bytes"], found["fits"]), (10, 1000, True))
        self.assertEqual(self.i.state.data["jobs"], {})

    def test_refused_without_room(self):
        self.space = im.KEEP_FREE + 1500
        with self.assertRaises(im.Refused) as e: self.i.create("alice", GOOD)
        self.assertEqual(e.exception.error, "not enough space")

    def test_bad_input(self):
        for data in ({}, {"address": "x", "password": "abcdefgh"}, {"address": "a@gmail.com", "password": "a\nb"}, {"address": "a/../b@gmail.com", "password": "abcdefgh"}, {"address": "--x@gmail.com", "password": "abcdefgh"}):
            with self.assertRaises(im.Refused): self.i.create("alice", data)

    def test_checks_are_limited(self):
        for _ in range(10): self.i.look("alice", "a@gmail.com", "abcdefgh")
        with self.assertRaises(im.Refused) as e: self.i.look("alice", "a@gmail.com", "abcdefgh")
        self.assertEqual(e.exception.code, 429)

    def test_password_is_encrypted_and_gone_when_done(self):
        self.i.create("alice", GOOD)
        self.assertNotIn("abcdefghijklmnop", open(self.path).read())
        self.run_once()
        self.assertEqual(self.job()["state"], "done")
        self.assertNotIn("password", self.job())
        self.assertEqual((self.job()["doneMessages"], self.job()["doneBytes"]), (10, 1000))
        self.assertEqual(sorted(os.listdir(self.scratch)), ["argv", "plan"])

    def test_command(self):
        self.i.create("alice", GOOD); self.run_once()
        argv = open(os.path.join(self.scratch, "argv")).read()
        self.assertIn("alice@example.test%import-writer@example.test", argv)
        self.assertIn("[Gmail]/Tous les messages=Import/someone@gmail.com/All Mail", argv)
        self.assertIn("--folderlast\n[Gmail]/Tous les messages", argv)
        self.assertNotIn("abcdefghijklmnop", argv); self.assertNotIn("writer-secret", argv)
        self.assertNotIn("--delete", argv)
        # a message without a Message-ID is copied too (infra#34), once: not told apart by its number in a folder
        self.assertIn("--addheader", argv)
        for header in ("Message-Id", "Received", "Date", "From", "Subject"): self.assertIn(f"--useheader\n{header}", argv)

    def test_done_leaves_a_message_in_the_inbox(self):
        self.i.create("alice", GOOD); self.run_once()
        [(folder, raw)] = self.stalwart.left
        self.assertEqual(folder, "INBOX"); self.assertIn(b"To: alice@example.test", raw)

    def test_one_import_per_person(self):
        self.i.create("alice", GOOD)
        with self.assertRaises(im.Refused) as e: self.i.create("alice", GOOD)
        self.assertEqual(e.exception.error, "already importing")

    def test_oldest_first_and_a_paused_one_does_not_block(self):
        self.i.create("alice", GOOD); self.now += 1; self.i.create("bob", GOOD)
        self.assertEqual(self.i.next_due(), "alice")
        self.job().update(state="paused", until=self.now + 999)
        self.assertEqual(self.i.next_due(), "bob")

    def test_google_cutting_pauses_a_day(self):
        self.i.create("alice", GOOD); self.plan("cut"); t = time.time(); self.run_once()
        self.assertLess(time.time() - t, 10)
        self.assertEqual((self.job()["state"], self.job()["reason"], self.job()["until"]), ("paused", "daily limit", self.now + im.DAY))
        self.assertIsNone(self.i.next_due())
        self.now += im.DAY + 1; self.plan("ok"); self.run_once()
        self.assertEqual(self.job()["state"], "done")

    def test_our_own_daily_limit(self):
        self.i.create("alice", GOOD); self.plan("big"); self.run_once()
        self.assertEqual(self.job()["reason"], "daily limit")
        self.job()["until"] = self.now
        self.run_once()                                   # still within the 24 hours: does not start
        self.assertEqual((self.job()["state"], self.job()["until"]), ("paused", self.now + im.DAY))

    def test_revoked_password_needs_the_person(self):
        self.i.create("alice", GOOD); self.gmail.refuse = True; self.run_once()
        self.assertEqual((self.job()["state"], self.job()["reason"]), ("attention", "sign-in refused"))
        self.assertIsNone(self.i.next_due())
        with self.assertRaises(im.Refused): self.i.new_password("alice", {"password": "stillwrong"})
        self.gmail.refuse = False
        self.i.new_password("alice", {"password": "newpassword"})
        self.run_once(); self.assertEqual(self.job()["state"], "done")

    def test_gmail_unreachable_is_not_a_bad_password(self):
        self.i.create("alice", GOOD); self.gmail.down = True; self.run_once()
        self.assertEqual((self.job()["state"], self.job()["reason"]), ("paused", "no answer from Gmail"))

    def test_writer_refused_never_reaches_imapsync(self):
        self.i.create("alice", GOOD); self.stalwart.refuse = True; self.run_once()
        self.assertEqual(self.job()["reason"], "server")
        self.assertEqual(len(self.stalwart.users), 1)
        self.assertFalse(os.path.exists(os.path.join(self.scratch, "argv")))

    def test_disk_full_pauses(self):
        self.i.create("alice", GOOD); self.space = GB; self.run_once()
        self.assertEqual(self.job()["reason"], "disk full")

    def test_a_run_that_keeps_failing_ends_up_with_the_person(self):
        self.i.create("alice", GOOD); self.plan("crash")
        for wait in im.RETRIES:
            self.run_once(); self.assertEqual(self.job()["until"], self.now + wait); self.now += wait + 1
        self.run_once()
        self.assertEqual((self.job()["state"], self.job()["reason"]), ("attention", "keeps failing"))

    def test_errors_with_progress_are_tried_again(self):
        self.i.create("alice", GOOD); self.plan("errors"); self.run_once()
        self.assertEqual((self.job()["state"], self.job()["reason"], self.job()["tries"]), ("paused", "interrupted", 0))

    def test_password_is_dropped_after_30_days(self):
        self.i.create("alice", GOOD); self.job().update(state="paused", until=self.now + 99 * im.DAY)
        self.now += im.KEEP_PASSWORD + 1
        self.assertIsNone(self.i.next_due())
        self.assertNotIn("password", self.job()); self.assertEqual(self.job()["reason"], "expired")

    def test_cancel_stops_a_running_import(self):
        self.i.create("alice", GOOD); self.plan("slow")
        t = threading.Thread(target=self.i.work, args=("alice",)); t.start()
        for _ in range(100):
            if self.i.process: break
            time.sleep(0.05)
        self.i.cancel("alice"); t.join(10)
        self.assertFalse(t.is_alive()); self.assertEqual(self.job()["state"], "cancelled")
        self.assertNotIn("password", self.job()); self.assertEqual(self.stalwart.left, [])

    def test_a_restart_goes_on(self):
        self.i.create("alice", GOOD); self.job()["state"] = "running"; self.i.state.save()
        self.i = self.make(); self.assertEqual(self.job()["state"], "queued")

    def test_someone_who_left_is_not_imported_for(self):
        self.i.create("alice", GOOD); self.i.directory.team = {"bob"}; self.run_once()
        self.assertEqual(self.job()["state"], "cancelled"); self.assertNotIn("password", self.job())

    def test_messages_in_every_language(self):
        for lang in ("fr", "en", "de", "es", None, "ja"):
            for kind in ("done", "password", "failing"):
                self.assertIn(b"To: a@b.test", notify.message(lang, kind, "a@b.test", "x@gmail.com", 3, "konbi"))

class Http(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.i = im.Imports(im.State(os.path.join(self.tmp.name, "s.json"), b"k" * 40), FakeDirectory(), FakeImap("g"), FakeImap("s"), "w", "p", self.tmp.name, lambda: 100 * GB)
        self.servers = []
        for handler in (im.api_handler(self.i), im.provision_handler(self.i, SECRET, "http://import-service:8000")):
            handler.log_message = lambda *a: None
            s = ThreadingHTTPServer(("127.0.0.1", 0), handler)
            threading.Thread(target=s.serve_forever, daemon=True).start(); self.servers.append(s)

    def tearDown(self):
        for s in self.servers: s.shutdown(); s.server_close()
        self.tmp.cleanup()

    def call(self, method, path, body=None, headers=None, server=0):
        req = urllib.request.Request(f"http://127.0.0.1:{self.servers[server].server_port}{path}", None if body is None else json.dumps(body).encode(), headers or {}, method=method)
        try:
            with urllib.request.urlopen(req) as r: return r.status, json.load(r)
        except urllib.error.HTTPError as e: return e.code, json.load(e)

    def key(self, person, **over):
        body = {"ts": time.time(), "pluginId": "import", "credentialId": "service", "username": person + "@example.test", **over}
        sig = hmac.new(SECRET, json.dumps(body).encode(), hashlib.sha256).hexdigest()
        return self.call("POST", "/provision", body, {"X-Provision-Signature": sig}, server=1)

    def as_(self, person): return {"Authorization": "Bearer " + self.key(person)[1]["secret"]}

    def test_no_key_no_entry(self):
        self.assertEqual(self.call("GET", "/import")[0], 401)

    def test_provisioning_is_checked(self):
        self.assertEqual(self.call("POST", "/provision", {}, {"X-Provision-Signature": "no"}, server=1)[0], 401)
        self.assertEqual(self.key("alice", ts=1)[0], 401)
        self.assertEqual(self.key("alice", pluginId="backup")[0], 404)
        self.assertEqual(self.key("mallory")[0], 403)

    def test_each_person_sees_and_cancels_only_their_own(self):
        alice, bob = self.as_("alice"), self.as_("bob")
        status, made = self.call("POST", "/import", GOOD, alice)
        self.assertEqual((status, made["import"]["state"]), (200, "queued"))
        self.assertNotIn("password", made["import"])
        self.assertEqual(self.call("GET", "/import", headers=bob)[1], {"import": None})
        self.call("DELETE", "/import", headers=bob)
        self.assertEqual(self.call("GET", "/import", headers=alice)[1]["import"]["state"], "queued")
        self.assertEqual(self.call("DELETE", "/import", headers=alice)[1]["import"]["state"], "cancelled")

class Wiring(unittest.TestCase):
    def test_the_webmail_proxy_may_call_the_service(self):
        # The plugin reaches the service through Bulwark's proxy, which refuses private addresses not listed.
        path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "compose.yaml")
        line = next(l for l in open(path) if "PLUGIN_PROXY_PRIVATE_ORIGINS:" in l)
        self.assertIn("http://import-service:8000", line.split(":", 1)[1].strip().split(","))


if __name__ == "__main__":
    unittest.main(verbosity=2)
