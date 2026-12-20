"""Open sign-up (admin_signup.py): the form, the link by mail, the account made when it is opened."""
import http.client, os, re, sys, tempfile, threading, unittest
from http.server import ThreadingHTTPServer
sys.path.insert(0, "/app"); sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault("MAIL_DOMAIN", "konbi.test")
import admin_signup, admin_service as svc, admin_store as store
from admin_lldap import Error
from test_admin_service import FakeLdap, FakeSteps, FakeServers

class Base(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory(); self.addCleanup(d.cleanup); store.DIR = d.name
        self.sent = []; self.clock = [1_800_000_000.0]
        self.ldap = FakeLdap(); self.ldap.create_group("testers")
        self.admin = svc.Admin(self.ldap, FakeSteps(), servers=FakeServers(), mail=lambda *a, **k: self.sent.append(("invite",) + a), mailer=lambda *a, **k: self.sent.append(a))
        self.s = admin_signup.Signup(self.admin, svc.valid_person, "https://mail.konbi.test", group="testers", gb=5, per_day=3, now=lambda: self.clock[0])
    def ask(self, **over):
        f = {"first": "Jo", "last": "Li", "outside": "jo@example.org", **over}
        return self.s.request(f, over.pop("ip", "1.1.1.1"), "fr")
    def token(self):
        return re.search(r"/inscription/confirm/(\S+)", self.sent[-1][2]).group(1)

class Request(Base):
    def test_mails_a_link_and_makes_nothing_yet(self):
        self.ask()
        to, subject, body = self.sent[-1]
        self.assertEqual(to, "jo@example.org"); self.assertIn("https://mail.konbi.test/inscription/confirm/", body); self.assertIn("Jo", body)
        self.assertNotIn("jo.li", self.ldap.users)
    def test_closed_without_a_group(self):
        s = admin_signup.Signup(self.admin, svc.valid_person, "https://x", group="")
        with self.assertRaises(Error) as e: s.request({"first": "a", "last": "b", "outside": "a@b.org"}, "1.1.1.1")
        self.assertEqual(e.exception.status, 404)
    def test_what_the_person_can_fix(self):
        for n, (over, code) in enumerate((({"first": ""}, "bad name"), ({"uid": "Bad Name"}, "bad username"), ({"uid": "alice"}, "username taken"),
                           ({"uid": "admin"}, "bad username"), ({"outside": "nope"}, "bad outside address"), ({"outside": "me@konbi.test"}, "bad outside address"))):
            with self.assertRaises(Error, msg=code) as e: self.ask(**{"ip": f"9.9.9.{n}", "outside": f"x{n}@example.org", **over})
            self.assertEqual(e.exception.code, code)
        self.assertEqual(self.sent, [])
    def test_a_robot_gets_nothing(self):
        self.ask(website="http://spam"); self.assertEqual(self.sent, [])
    def test_an_address_with_an_account_gets_no_mail_and_no_clue(self):
        self.ldap.users["alice"]["outside"] = "jo@example.org"
        self.ask(); self.assertEqual(self.sent, [])
    def test_rate_limits(self):
        for i in range(5): self.ask(outside=f"p{i}@example.org")
        with self.assertRaises(Error) as e: self.ask(outside="p9@example.org")
        self.assertEqual(e.exception.status, 429)
        self.clock[0] += 3700; self.ask(outside="p9@example.org")             # an hour later
    def test_three_asks_per_address(self):
        for i in range(3): self.ask(ip=None or f"2.2.2.{i}")
        with self.assertRaises(Error): self.ask(ip="2.2.2.9")

class Mail(Base):
    def test_a_short_link_that_says_nothing_about_the_person(self):
        self.ask()
        self.assertRegex(self.token(), r"^[A-Za-z0-9_-]{24}$")
    def test_signed_with_a_button(self):
        import signature
        self.ask()
        plain, page = signature.signed(self.sent[-1][2], "fr", "https://mail.konbi.test")
        self.assertIn("-- \n", plain); self.assertIn("Comptes", plain)
        self.assertIn('href="https://mail.konbi.test/inscription/confirm/', page); self.assertIn("cid:fuji@konbi", page)

class Confirm(Base):
    def test_makes_the_account_in_the_group_with_its_space(self):
        self.ask(); link = self.s.confirm(self.token())
        self.assertRegex(link, r"/invite/[A-Za-z0-9_-]{20,}$")
        p = self.ldap.person("jo.li")
        self.assertEqual(set(p["groups"]), {"mail", "files", "testers"}); self.assertNotIn("konbi", p["groups"])
        self.assertEqual(p["outside"], "jo@example.org")
        self.assertEqual(store.meta("jo.li")["total"], 5)
        self.assertFalse([m for m in self.sent if m[0] == "invite"])         # the link is handed over, not mailed twice
    def test_works_once(self):
        self.ask(); t = self.token(); self.s.confirm(t)
        with self.assertRaises(Error) as e: self.s.confirm(t)
        self.assertEqual(e.exception.status, 410)
    def test_expires_and_cannot_be_forged(self):
        self.ask(); t = self.token()
        with self.assertRaises(Error): self.s.confirm(t[:-3] + "abc")
        with self.assertRaises(Error): self.s.confirm("x" * 40)
        self.clock[0] += 3 * 3600
        with self.assertRaises(Error) as e: self.s.confirm(t)
        self.assertEqual(e.exception.status, 410)
    def test_a_day_has_a_limit(self):
        for i in range(4): self.ask(first="P", last=f"n{i}", outside=f"p{i}@example.org", ip=f"3.3.3.{i}")
        tokens = [re.search(r"/inscription/confirm/(\S+)", m[2]).group(1) for m in self.sent]
        for t in tokens[:3]: self.s.confirm(t)
        with self.assertRaises(Error) as e: self.s.confirm(tokens[3])
        self.assertEqual(e.exception.status, 503)
        with self.assertRaises(Error) as e: self.ask(first="Q", last="q", outside="q@example.org", ip="3.3.3.9")
        self.assertEqual(e.exception.status, 503)
        self.clock[0] += 86400; self.ask(first="Q", last="q", outside="q@example.org", ip="3.3.3.9")     # the next day

class Pages(Base):
    def test_the_pages(self):
        svc.InviteHandler.admin = self.admin; svc.InviteHandler.signup = self.s
        server = ThreadingHTTPServer(("127.0.0.1", 0), svc.InviteHandler)
        threading.Thread(target=server.serve_forever, daemon=True).start(); self.addCleanup(server.server_close); self.addCleanup(server.shutdown)
        def get(path, body=None):
            c = http.client.HTTPConnection(*server.server_address, timeout=10)
            c.request("POST" if body is not None else "GET", path, body, {"Content-Type": "application/x-www-form-urlencoded", "Accept-Language": "fr"} if body is not None else {"Accept-Language": "fr"})
            r = c.getresponse(); out = (r.status, r.read().decode(), r.getheader("Location")); c.close(); return out
        s, page, _ = get("/inscription"); self.assertEqual(s, 200); self.assertIn("Créer un compte", page); self.assertIn("5 Go", page)
        s, page, _ = get("/inscription", "first=Jo&last=Li&outside=nope"); self.assertEqual(s, 400); self.assertIn("pas valable", page); self.assertIn('value="Jo"', page)
        s, page, _ = get("/inscription", "first=Jo&last=Li&outside=jo%40example.org"); self.assertEqual(s, 200); self.assertIn("Vérifiez votre messagerie", page)
        s, _, where = get("/inscription/confirm/" + self.token()); self.assertEqual(s, 303); self.assertRegex(where, r"/invite/")
        self.assertEqual(get("/inscription/confirm/" + self.token())[0], 410)
        self.s.group = ""; s, page, _ = get("/inscription"); self.assertEqual(s, 404); self.assertIn("fermées", page)

if __name__ == "__main__": unittest.main()
