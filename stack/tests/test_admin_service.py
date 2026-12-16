"""The Admin service (sftpgo-hooks admin_service.py), with LLDAP and the other servers faked:
  docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" sftpgo-hooks python3 /tests/test_admin_service.py"""
import base64, http.client, json, os, sys, tempfile, threading, unittest
from http.server import ThreadingHTTPServer
from unittest import mock
sys.path.insert(0, "/app")
os.environ.setdefault("MAIL_DOMAIN", "konbi.test")
import admin_quota, admin_service as svc, admin_store as store
from admin_lldap import Error

class FakeLdap:
    def __init__(self):
        self.users = {}; self.gid = {"mail": 1, "files": 2, "konbi": 3, "lldap_admin": 4}; self.members = {g: set() for g in self.gid}; self.passwords = {}
        for u, groups in (("root1", ["lldap_admin", "mail", "files"]), ("alice", ["mail", "files"])):
            self.users[u] = {"uid": u, "mail": f"{u}@konbi.test", "name": u, "created": "2026-11-26", "outside": "", "aliases": []}
            for g in groups: self.members[g].add(u)
    def _p(self, uid):
        u = self.users.get(uid)
        return {**u, "groups": sorted(g for g, m in self.members.items() if uid in m)} if u else None
    def people(self): return [self._p(u) for u in self.users]
    def person(self, uid): return self._p(uid)
    def groups(self): return [{"id": i, "name": n, "members": sorted(self.members[n]), **self.addresses.get(i, {"mail": "", "aliases": []})} for n, i in self.gid.items()]
    addresses = {}
    def create_group(self, name): self.gid[name] = max(self.gid.values()) + 1; self.members[name] = set(); self.addresses = dict(self.addresses)
    def rename_group(self, gid, name):
        old = next(n for n, i in self.gid.items() if i == gid); self.gid[name] = self.gid.pop(old); self.members[name] = self.members.pop(old)
    def delete_group(self, gid):
        old = next(n for n, i in self.gid.items() if i == gid); del self.gid[old], self.members[old]
    def set_group_addresses(self, gid, mail, aliases, had): self.addresses = {**self.addresses, gid: {"mail": mail, "aliases": list(aliases)}}
    def create(self, uid, email, name, outside, aliases): self.users[uid] = {"uid": uid, "mail": email, "name": name, "created": "2026-12-02", "outside": outside, "aliases": list(aliases)}
    def update(self, uid, name=None, outside=None, aliases=None):
        u = self.users[uid]
        if name is not None: u["name"] = name
        if outside is not None: u["outside"] = outside
        if aliases is not None: u["aliases"] = list(aliases)
    def delete(self, uid): self.users.pop(uid)
    def add_to(self, uid, gid): self.members[next(n for n, i in self.gid.items() if i == gid)].add(uid)
    def remove_from(self, uid, gid): self.members[next(n for n, i in self.gid.items() if i == gid)].discard(uid)
    def set_password(self, uid, pw): self.passwords[uid] = pw
    pictures = {}
    def avatars(self): return dict(self.pictures)
    def set_avatar(self, uid, value): self.pictures = {k: v for k, v in {**self.pictures, uid: value}.items() if v}
    def check_password(self, uid, pw): return self.passwords.get(uid, "alice-pass-1") == pw

class FakeSteps:
    def __init__(self): self.calls = []; self.fail = set()
    def _do(self, n, uid):
        if n in self.fail: raise RuntimeError(f"{n} down")
        self.calls.append((n, uid))
    def mailbox(self, uid, mail): self._do("mail", uid)
    def drive(self, uid, mail): self._do("drive", uid)
    def photos(self, uid, mail): self._do("photos", uid)

class FakeServers:
    GB = 1024 ** 3
    def __init__(self): self.used = {"drive": 1 * self.GB, "photos": 2 * self.GB}; self.limits = {}
    def usage(self, uid, mail): return dict(self.used)
    def set_limits(self, uid, mail, drive=None, photos=None): self.limits[uid] = {"drive": drive, "photos": photos}

class Space(unittest.TestCase):
    def test_plan_offers_what_is_left_to_each_server(self):
        gb = admin_quota.GB
        limits, free = admin_quota.plan(5, {"drive": 1 * gb, "photos": 2 * gb})
        self.assertEqual(free, 2 * gb); self.assertEqual(limits, {"drive": 3 * gb, "photos": 4 * gb})
        limits, free = admin_quota.plan(5, {"drive": 3 * gb, "photos": 3 * gb})          # over: no room anywhere
        self.assertEqual((free, limits), (0, {"drive": 3 * gb, "photos": 3 * gb}))

class Admin(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory(); self.addCleanup(d.cleanup)
        p = mock.patch.object(store, "DIR", d.name); p.start(); self.addCleanup(p.stop)
        self.ldap, self.steps, self.servers = FakeLdap(), FakeSteps(), FakeServers()
        lim = mock.patch.object(admin_quota, "LIMITS", d.name + "/limits.json"); lim.start(); self.addCleanup(lim.stop)
        self.a = svc.Admin(self.ldap, self.steps, servers=self.servers)
        self.f = {"first": "Marie", "last": "Dupont", "outside": "marie@example.org", "groups": ["mail", "files", "konbi"]}

    def test_picture_is_a_small_jpeg_and_private_shows_only_ones_groups(self):
        jpeg = base64.b64encode(b"\xff\xd8\xff" + b"0" * 20).decode()
        for bad in ("not base64!", base64.b64encode(b"<svg>").decode(), base64.b64encode(b"\xff\xd8\xff" + b"0" * svc.MAX_AVATAR).decode()):
            with self.assertRaises(Error): self.a.set_avatar("alice", {"avatar": bad})
        self.a.set_avatar("alice", {"avatar": jpeg}); self.a.set_avatar("root1", {"avatar": jpeg})
        with mock.patch.object(svc.directory, "PRIVATE", False):
            self.assertEqual(set(self.a.avatars("alice")["avatars"]), {"alice@konbi.test", "root1@konbi.test"})
        with mock.patch.object(svc.directory, "PRIVATE", True):
            self.assertEqual(set(self.a.avatars("alice")["avatars"]), {"alice@konbi.test"})
        self.a.set_avatar("alice", {"avatar": None})
        self.assertEqual(self.a.my_avatar("alice"), {"avatar": None})

    def test_invite_makes_everything_and_a_link(self):
        r = self.a.invite("root1", self.f)
        self.assertEqual(r["person"]["uid"], "marie.dupont")
        self.assertEqual(r["person"]["groups"], ["files", "konbi", "mail"])
        self.assertEqual(r["person"]["outside"], "marie@example.org")
        self.assertEqual({c[0] for c in self.steps.calls}, {"mail", "drive", "photos"})
        self.assertTrue(r["link"].endswith(r["link"].rsplit("/", 1)[1]) and "/invite/" in r["link"])
        self.assertEqual(store.journal()[-1]["kind"], "invite")
        m = r["message"]                                   # the administrator's own message, for the composer
        self.assertEqual((m["to"], m["subject"]), ("marie@example.org", "Your konbi account"))
        self.assertIn(r["link"], m["body"]); self.assertTrue(m["body"].rstrip().endswith("root1"))

    def test_one_space_for_all_three(self):
        r = self.a.invite("root1", {**self.f, "total": 8})["person"]
        self.assertEqual(r["space"]["total"], 8); self.assertEqual(r["space"]["used"]["drive"], 1024 ** 3)
        lim = self.servers.limits["marie.dupont"]; self.assertEqual(lim["drive"], (1 + 5) * 1024 ** 3)   # 8 - 1 - 2 = 5 left
        self.a.update("root1", "marie.dupont", {"total": 4})
        self.assertEqual(self.servers.limits["marie.dupont"]["drive"], 2 * 1024 ** 3)
        self.assertEqual(json.load(open(admin_quota.LIMITS))["marie.dupont"]["drive"], 2 * 1024 ** 3)
        with self.assertRaises(Error): self.a.update("root1", "marie.dupont", {"total": 0})

    def test_the_link_works_once_and_sets_the_password(self):
        link = self.a.invite("root1", self.f)["link"]; token = link.rsplit("/", 1)[1]
        self.assertEqual(self.a.set_password(token, "correct horse battery"), "marie.dupont")
        self.assertEqual(self.ldap.passwords["marie.dupont"], "correct horse battery")
        with self.assertRaises(Error): self.a.set_password(token, "another long password")

    def test_short_password_does_not_use_the_link(self):
        token = self.a.invite("root1", self.f)["link"].rsplit("/", 1)[1]
        with self.assertRaises(Error): self.a.set_password(token, "short")
        self.assertEqual(self.a.set_password(token, "long enough password"), "marie.dupont")

    def test_a_failed_step_is_kept_and_retried(self):
        self.steps.fail = {"drive"}
        r = self.a.invite("root1", self.f)
        self.assertEqual(r["person"]["steps"]["drive"], "failed"); self.assertIsNone(r["link"])
        self.steps.fail = set()
        r = self.a.finish("root1", "marie.dupont", send=True)
        self.assertEqual(r["person"]["steps"]["drive"], "done"); self.assertIn("/invite/", r["link"])

    def test_refused_names(self):
        for bad in ({"uid": "admin"}, {"uid": "postmaster"}, {"uid": "alice"}, {"uid": "Bad Name"}, {"outside": "nobody"}, {"outside": "x@konbi.test"}, {"first": ""}):
            with self.assertRaises(Error, msg=bad): self.a.invite("root1", {**self.f, **bad})
        self.assertNotIn("marie.dupont", self.ldap.users)

    def test_the_last_administrator_stays(self):
        with self.assertRaises(Error): self.a.update("alice", "root1", {"groups": ["mail"]})
        with self.assertRaises(Error): self.a.disable("alice", "root1")
        with self.assertRaises(Error): self.a.delete("alice", "root1", "root1")

    def test_disable_and_enable(self):
        self.a.disable("root1", "alice")
        self.assertEqual(self.ldap.person("alice")["groups"], []); self.assertIn("alice", self.ldap.passwords)
        r = self.a.enable("root1", "alice")
        self.assertEqual(self.ldap.person("alice")["groups"], ["files", "mail"]); self.assertIn("/invite/", r["link"])
        with self.assertRaises(Error): self.a.disable("root1", "root1")

    def test_delete_needs_the_name(self):
        with self.assertRaises(Error): self.a.delete("root1", "alice", "ali")
        self.a.delete("root1", "alice", "alice"); self.assertNotIn("alice", self.ldap.users)

    def test_aliases(self):
        self.a.update("root1", "alice", {"aliases": ["a", "contact@konbi.test"]})
        self.assertEqual(self.ldap.users["alice"]["aliases"], ["a@konbi.test", "contact@konbi.test"])
        with self.assertRaises(Error): self.a.update("root1", "root1", {"aliases": ["a@konbi.test"]})
        with self.assertRaises(Error): self.a.update("root1", "alice", {"aliases": ["info"]})

    def test_admin_check_follows_ldap(self):
        self.assertTrue(self.a.is_admin("root1")); self.assertFalse(self.a.is_admin("alice")); self.assertFalse(self.a.is_admin("nobody"))

class Forgot(Admin):
    def setUp(self):
        super().setUp(); self.sent = []
        self.a.mailer = lambda to, subject, body: self.sent.append((to, subject, body))
        self.ldap.users["alice"]["outside"] = "alice@example.org"

    def test_a_link_goes_to_the_outside_address(self):
        self.assertTrue(self.a.forgot("alice"))
        to, subject, body = self.sent[0]
        self.assertEqual(to, "alice@example.org"); self.assertIn("/invite/", body)
        token = body.split("/invite/")[1].split()[0]
        self.assertEqual(self.a.set_password(token, "a brand new password"), "alice")

    def test_by_address_and_nothing_for_others(self):
        self.assertTrue(self.a.forgot("Alice@konbi.test"))
        self.assertFalse(self.a.forgot("nobody")); self.assertFalse(self.a.forgot("root1"))   # root1 has no outside address
        self.assertFalse(self.a.forgot("stalwart")); self.assertEqual(len(self.sent), 1)

    def test_not_for_a_disabled_person_and_limited(self):
        self.a.disable("root1", "alice"); self.assertFalse(self.a.forgot("alice"))
        self.a.enable("root1", "alice")
        for _ in range(5): self.a.forgot("alice")
        self.assertEqual(len(self.sent), 2)                                  # three asks an hour for a name, the refused one included

class MailedInvitations(unittest.TestCase):
    def setUp(self):
        Admin.setUp(self); self.sent = []; self.broken = False
        def mail(to, subject, body, reply_to=None):
            if self.broken: raise OSError("mail server away")
            self.sent.append((to, body, reply_to))
        self.a.mail = mail
        self.ldap.users["alice"]["outside"] = "alice@example.org"

    def test_sent_by_itself_and_replies_to_the_administrator(self):
        got = self.a.reinvite("root1", "alice")
        self.assertEqual((got["sentTo"], got["message"]), ("alice@example.org", None)); self.assertIn("/invite/", got["link"])
        to, body, reply_to = self.sent[0]
        self.assertEqual((to, reply_to), ("alice@example.org", self.ldap.person("root1")["mail"])); self.assertIn("/invite/", body)

    def test_the_link_is_shown_when_the_mail_cannot_leave(self):
        self.broken = True
        got = self.a.reinvite("root1", "alice")
        self.assertTrue(got["mailFailed"]); self.assertIn("/invite/", got["link"]); self.assertEqual(got["message"]["to"], "alice@example.org")

    def test_a_new_account_gets_it_once_complete(self):
        self.steps.fail = {"drive"}
        got = self.a.invite("root1", self.f)
        self.assertEqual((self.sent, got["link"]), ([], None))              # not before the account works
        self.steps.fail = set()
        got = self.a.finish("root1", "marie.dupont", send=True)             # "Retry"
        self.assertEqual((got["sentTo"], got["person"]["steps"]["invite"]), ("marie@example.org", "done")); self.assertIn(got["link"], self.sent[-1][1])
        self.a.finish("root1", "marie.dupont", send=True); self.assertEqual(len(self.sent), 1)

class Languages(unittest.TestCase):
    def test_every_text_in_every_language(self):
        for lang, texts in svc.TEXTS.items(): self.assertEqual(set(texts), set(svc.TEXTS["en"]), lang)

    def test_a_locale_or_a_browser_header(self):
        self.assertEqual([svc.language(x) for x in ("fr", "de-CH,fr;q=0.8", "es,fr;q=0.8", "es", None)], ["fr", "de", "fr", "en", "en"])

    def test_the_invitation_in_the_administrator_s_language(self):
        Admin.setUp(self); sent = []
        self.a.mail = lambda to, subject, body, reply_to=None: sent.append((subject, body))
        self.a.invite("root1", {**self.f, "lang": "fr"})
        self.assertEqual(sent[0][0], "Votre compte konbi"); self.assertTrue(sent[0][1].startswith("Bonjour Marie,")); self.assertIn("/invite/", sent[0][1])

class TeamByDefault(unittest.TestCase):
    def test_not_where_people_are_kept_apart(self):
        import importlib
        self.addCleanup(importlib.reload, store)
        for directory, team in (("open", True), ("private", False)):
            with mock.patch.dict(os.environ, {"DIRECTORY": directory}):
                self.assertEqual("konbi" in importlib.reload(store).DEFAULTS["groups"], team, directory)

class Own(Admin):
    def test_change_own_password(self):
        self.a.change_password("alice", {"current": "alice-pass-1", "new": "a much longer one"})
        self.assertEqual(self.ldap.passwords["alice"], "a much longer one")
        self.assertEqual(store.journal()[0]["text"], "changed their own password")
        for bad in ({"current": "nope", "new": "a much longer one"}, {"current": "a much longer one", "new": "short"}, {"current": "a much longer one", "new": "a much longer one"}):
            with self.assertRaises(Error, msg=bad): self.a.change_password("alice", bad)

    def test_guessing_is_stopped(self):
        for _ in range(5):
            with self.assertRaises(Error): self.a.change_password("alice", {"current": "wrong", "new": "a long enough one"})
        with self.assertRaises(Error) as e: self.a.change_password("alice", {"current": "alice-pass-1", "new": "a long enough one"})
        self.assertEqual(e.exception.code, "too many tries")

class Http(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dir = tempfile.TemporaryDirectory()
        store.DIR = cls.dir.name + "/state"
        cls.keys = cls.dir.name + "/keys.json"; svc.KEYS = cls.keys
        json.dump({"k-admin": "root1|admin", "k-user": "alice|admin", "k-other": "root1|drive-projects", "k-own": "alice|account", "k-own-admin": "root1|account"}, open(cls.keys, "w"))
        svc.Handler.admin = svc.Admin(FakeLdap(), FakeSteps(), servers=FakeServers())
        admin_quota.LIMITS = cls.dir.name + "/limits.json"
        svc.Handler.log_message = lambda *a: None
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), svc.Handler)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
    @classmethod
    def tearDownClass(cls): cls.server.shutdown(); cls.server.server_close(); cls.dir.cleanup()

    def ask(self, method, path, key=None, body=None):
        c = http.client.HTTPConnection(*self.server.server_address, timeout=10)
        c.request(method, path, json.dumps(body) if body is not None else None, {"Authorization": f"Bearer {key}"} if key else {})
        r = c.getresponse(); raw = r.read(); c.close()
        return r.status, json.loads(raw) if raw else None

    def test_who_may_call(self):
        self.assertEqual(self.ask("GET", "/admin/people")[0], 401)
        self.assertEqual(self.ask("GET", "/admin/people", "nope")[0], 401)
        self.assertEqual(self.ask("GET", "/admin/people", "k-other")[0], 401)          # a key for another plugin
        self.assertEqual(self.ask("GET", "/admin/people", "k-user")[0], 403)           # not an administrator
        self.assertEqual(self.ask("GET", "/admin/whoami", "k-admin"), (200, {"admin": True, "uid": "root1", "consoles": []}))

    def test_the_password_key_opens_only_the_password_route(self):
        self.assertEqual(self.ask("GET", "/admin/people", "k-own-admin")[0], 403)               # an administrator's own-password key is not an admin key
        self.assertEqual(self.ask("POST", "/account/password", "k-admin", {"current": "x", "new": "y" * 12})[0], 403)   # nor the admin key a password key
        self.assertEqual(self.ask("POST", "/account/password", "k-own", {"current": "bad", "new": "y" * 12})[0], 403)    # wrong current password
        self.assertEqual(self.ask("POST", "/account/password", "k-own", {"current": "alice-pass-1", "new": "y" * 12}), (200, {"ok": True}))
        self.assertEqual(self.ask("POST", "/account/password", None)[0], 401)

    def test_people_and_invite(self):
        s, people = self.ask("GET", "/admin/people", "k-admin"); self.assertEqual(s, 200)
        self.assertEqual({p["uid"] for p in people}, {"root1", "alice"})
        s, r = self.ask("POST", "/admin/people", "k-admin", {"first": "Jo", "last": "Li", "outside": "jo@example.org"})
        self.assertEqual((s, r["person"]["uid"]), (200, "jo.li"))
        self.assertEqual(self.ask("POST", "/admin/people", "k-admin", {"first": "Jo", "last": "Li", "outside": "jo@example.org"})[0], 409)
        self.assertEqual(self.ask("GET", "/admin/journal", "k-admin")[1][0]["target"], "jo.li")


class InvitePage(unittest.TestCase):
    def test_the_page_draws(self):
        svc.InviteHandler.admin = svc.Admin(FakeLdap(), FakeSteps(), servers=FakeServers())
        d = tempfile.TemporaryDirectory(); self.addCleanup(d.cleanup); store.DIR = d.name
        token = store.make_invite("alice", 7)
        server = ThreadingHTTPServer(("127.0.0.1", 0), svc.InviteHandler)
        threading.Thread(target=server.serve_forever, daemon=True).start(); self.addCleanup(server.server_close); self.addCleanup(server.shutdown)
        def get(path, body=None):
            c = http.client.HTTPConnection(*server.server_address, timeout=10)
            c.request("POST" if body else "GET", path, body, {"Content-Type": "application/x-www-form-urlencoded"} if body else {})
            r = c.getresponse(); out = (r.status, r.read().decode(), r.getheader("Clear-Site-Data")); c.close(); return out
        self.assertEqual(get("/healthz")[0], 200)
        s, text, _ = get("/forgot"); self.assertEqual(s, 200); self.assertIn("Forgot your password", text)
        s, text, _ = get("/forgot", "who=nobody"); self.assertEqual(s, 200); self.assertIn("Check your mail", text)   # the same for anyone
        s, text, _ = get(f"/invite/{token}"); self.assertEqual(s, 200); self.assertIn("Choose a password", text)
        self.assertEqual(get("/invite/" + "x" * 30)[0], 410)
        self.assertEqual(get(f"/invite/{token}", "password=abcdefghij&again=different1")[0], 400)
        s, text, wipe = get(f"/invite/{token}", "password=abcdefghijkl&again=abcdefghijkl")
        self.assertEqual(s, 200); self.assertIn("cookies", wipe); self.assertIn("Sign in", text)    # nobody else's session stays
        self.assertEqual(get(f"/invite/{token}")[0], 410)

class LastSignIn(unittest.TestCase):
    def test_from_authelias_log(self):
        import admin_mfa, sqlite3
        d = tempfile.TemporaryDirectory(); self.addCleanup(d.cleanup); admin_mfa.DB = os.path.join(d.name, "db.sqlite3")
        c = sqlite3.connect(admin_mfa.DB)
        c.execute("CREATE TABLE authentication_logs (id INTEGER PRIMARY KEY, time DATETIME, successful BOOLEAN, banned BOOLEAN DEFAULT 0, username VARCHAR(100), auth_type VARCHAR(8) DEFAULT '1FA')")
        for t, ok, u, a in (("2026-12-14 10:00:00.5+00:00", 1, "alice", "1FA"), ("2026-12-15 09:00:00.1+00:00", 1, "alice", "1FA"), ("2026-12-15 10:00:00+00:00", 0, "alice", "1FA"),
                            ("2026-12-15 11:00:00+00:00", 1, "alice", "TOTP"), ("2026-12-13 08:00:00+00:00", 1, "bob", "1FA"), ("2026-12-15 08:00:00+00:00", 0, "", "1FA")):
            c.execute("INSERT INTO authentication_logs (time, successful, username, auth_type) VALUES (?,?,?,?)", (t, ok, u, a))
        c.commit(); c.close()
        self.assertEqual(admin_mfa.last_sign_ins(), {"alice": "2026-12-15T09:00:00Z", "bob": "2026-12-13T08:00:00Z"})
        admin_mfa.DB = os.path.join(d.name, "missing.sqlite3"); self.assertEqual(admin_mfa.last_sign_ins(), {})

class ServiceKeys(unittest.TestCase):
    def setUp(self):
        import admin_services as sv
        self.sv = sv; d = tempfile.TemporaryDirectory(); self.addCleanup(d.cleanup)
        sv.FILE = os.path.join(d.name, "service-keys.json"); sv._cache.clear()

    def test_set_list_never_shows_the_key_and_remove(self):
        self.assertEqual(self.sv.listing()[0]["set"], False)
        self.sv.put("tmdb", " abcdef1234567890abcdef ")
        self.assertEqual(self.sv.listing()[0]["set"], True); self.assertNotIn("abcdef", json.dumps(self.sv.listing()))
        self.assertEqual(oct(os.stat(self.sv.FILE).st_mode & 0o777), "0o600")
        for bad in ("short", "has space in it 123456", "x" * 400, ""):
            with self.assertRaises(Error): self.sv.put("tmdb", bad)
        with self.assertRaises(Error): self.sv.put("nope", "abcdef1234567890")
        self.sv.remove("tmdb"); self.assertEqual(self.sv.listing()[0]["set"], False)

    def test_poster_only_a_plain_jpeg_path(self):
        jpeg = b"\xff\xd8\xff\xe0" + b"x" * 20
        out = self.sv.poster("/abc123XYZ.jpg", lambda url: jpeg)
        self.assertEqual(out["type"], "image/jpeg"); self.assertEqual(__import__("base64").b64decode(out["data"]), jpeg)
        for bad in ("../x.jpg", "/a/b.jpg", "https://evil.test/x.jpg", "/x.png", "", None):
            with self.assertRaises(Error, msg=str(bad)): self.sv.poster(bad, lambda url: jpeg)
        with self.assertRaises(Error): self.sv.poster("/notajpeg1.jpg", lambda url: b"<html>")

    def test_movies(self):
        self.assertEqual(self.sv.movies("2026-12-14", "2026-12-20"), {"configured": False, "movies": []})
        self.sv.put("tmdb", "abcdef1234567890abcdef"); asked = []
        def fetch(q): asked.append(q); return {"results": [{"id": 7, "title": "Un film", "release_date": "2026-12-16", "overview": "x" * 500, "genre_ids": [35, 18, 999], "vote_average": 7.26, "poster_path": "/abc123XYZ.jpg"}, {"id": 8, "title": "Autre", "poster_path": "https://evil.test/x.jpg"}]}
        out = self.sv.movies("2026-12-14", "2026-12-20", fetch)
        self.assertEqual(out["movies"][0]["genres"], ["Comédie", "Drame"]); self.assertEqual(len(out["movies"][0]["overview"]), 320)
        self.assertEqual([m["poster"] for m in out["movies"]], ["/abc123XYZ.jpg", None]); self.assertIn("region=FR", asked[0]); self.sv.movies("2026-12-14", "2026-12-20", fetch); self.assertEqual(len(asked), 1)   # cached
        self.sv._cache.clear(); self.sv.put("tmdb", "eyJhbGciOiJIUzI1NiJ9.payload_part-1.signature_part-2"); asked.clear()
        self.sv.movies("2026-12-14", "2026-12-20", fetch); self.assertNotIn("api_key", asked[0])      # a v4 token goes in a header
        with self.assertRaises(Error): self.sv.movies("tomorrow", "2026-12-20", fetch)
        self.sv._cache.clear()
        def down(q): raise OSError("secret url with " + q)
        with self.assertRaises(Error) as e: self.sv.movies("2026-12-14", "2026-12-21", down)
        self.assertEqual(str(e.exception), "upstream")

class GameRanking(unittest.TestCase):
    def setUp(self):
        import admin_games as g
        self.g = g; d = tempfile.TemporaryDirectory(); self.addCleanup(d.cleanup); g.FILE = os.path.join(d.name, "scores.json")
        self.names = {"alice": "Alice Martin", "bob": "Bob", "carl": "Carl de la Tour"}.get
        import datetime; self.today = datetime.date(2026, 12, 15)

    def post(self, uid, seconds, day="2026-12-15"):
        return self.g.route("POST", "wordsearch", {}, lambda: {"day": day, "seconds": seconds}, uid, self.names, self.today)

    def test_ranking_best_time_stays_and_names_are_short(self):
        self.post("alice", 300); self.post("bob", 200); self.post("carl", 250)
        out = self.post("alice", 400)                                   # slower: ignored
        self.assertEqual([(r["name"], r["seconds"], r["you"]) for r in out["ranking"]], [("Bob", 200, False), ("Carl T.", 250, False), ("Alice M.", 300, True)])
        out = self.post("alice", 100)                                   # faster: replaces
        self.assertEqual(out["ranking"][0]["name"], "Alice M.")
        got = self.g.route("GET", "wordsearch", {"day": "2026-12-15"}, None, "bob", self.names, self.today)
        self.assertTrue([r for r in got["ranking"] if r["you"]][0]["name"] == "Bob")
        self.assertEqual(self.g.route("GET", "wordsearch", {"day": "2026-12-14"}, None, "bob", self.names, self.today)["ranking"], [])

    def test_overall_counts_wins_podiums_and_games(self):
        self.post("alice", 300, "2026-12-14"); self.post("bob", 200, "2026-12-14")
        self.post("alice", 150); out = self.post("bob", 250)
        self.post("carl", 500)
        out = self.g.route("GET", "wordsearch", {"day": "2026-12-15"}, None, "alice", self.names, self.today)
        self.assertEqual([(r["name"], r["wins"], r["podiums"], r["played"], r["best"], r["you"]) for r in out["overall"]],
                         [("Alice M.", 1, 2, 2, 150, True), ("Bob", 1, 2, 2, 200, False), ("Carl T.", 0, 1, 1, 500, False)])

    def test_each_game_has_its_own_ranking(self):
        self.post("alice", 300)
        out = self.g.route("GET", "sudoku", {"day": "2026-12-15"}, None, "alice", self.names, self.today)
        self.assertEqual((out["ranking"], out["overall"]), ([], []))

    def test_refusals(self):
        for seconds in (3, 90000, "fast", True, None):
            with self.assertRaises(Error, msg=str(seconds)): self.post("alice", seconds)
        for day in ("2026-12-10", "tomorrowish", None): 
            with self.assertRaises(Error, msg=str(day)): self.post("alice", 100, day)
        with self.assertRaises(Error): self.g.route("GET", "chess", {"day": "2026-12-15"}, None, "a", self.names, self.today)

class SignInAfterChoosing(unittest.TestCase):
    def test_signed_in_at_once_when_authelia_says_yes(self):
        svc.InviteHandler.admin = svc.Admin(FakeLdap(), FakeSteps(), servers=FakeServers())
        d = tempfile.TemporaryDirectory(); self.addCleanup(d.cleanup); store.DIR = d.name
        asked = []
        svc.authelia_login = lambda uid, pw, ip: (asked.append(uid) or ["authelia_session=abc; Domain=x.test; Secure"])
        self.addCleanup(lambda: setattr(svc, "authelia_login", orig))
        server = ThreadingHTTPServer(("127.0.0.1", 0), svc.InviteHandler)
        threading.Thread(target=server.serve_forever, daemon=True).start(); self.addCleanup(server.server_close); self.addCleanup(server.shutdown)
        def call(path, body=None):
            c = http.client.HTTPConnection(*server.server_address, timeout=10)
            c.request("POST" if body else "GET", path, body, {"Content-Type": "application/x-www-form-urlencoded"} if body else {})
            r = c.getresponse(); r.read(); out = (r.status, r.getheader("Refresh"), r.getheader("Clear-Site-Data"), r.getheader("Set-Cookie"), r.getheader("Location")); c.close(); return out
        token = store.make_invite("alice", 7)
        status, refresh, wipe, cookie, _ = call(f"/invite/{token}", "password=abcdefghijkl&again=abcdefghijkl")
        self.assertEqual((status, asked), (200, ["alice"])); self.assertIn("cookies", wipe); self.assertIsNone(cookie)   # the wipe comes first
        go = refresh.split("url=")[1]; self.assertTrue(go.startswith("/invite/go/"))
        status, _, _, cookie, where = call(go)
        self.assertEqual(status, 303); self.assertIn("authelia_session=abc", cookie)
        status, _, _, cookie, _ = call(go)                                  # one use only
        self.assertEqual(status, 303); self.assertIsNone(cookie)

    def test_the_old_page_when_authelia_is_not_asked(self):
        self.assertIsNone(svc.authelia_login("alice", "x" * 12, "1.2.3.4"))   # AUTHELIA_URL empty here

orig = svc.authelia_login

class FakeShares:
    def __init__(self): self.folders = {}; self.albums = set(); self.fail = set()
    def folder(self, n): return {"mapped_path": self.folders[n]} if n in self.folders else None
    def has_album(self, n): return n in self.albums
    def copy_folder(self, old, new):
        if old in self.folders: self.folders[new] = self.folders[old]
    def drop_folder(self, n): self.folders.pop(n, None)
    def retire_folder(self, n):
        if n in self.folders: self.folders["retired-" + n] = self.folders.pop(n)
    def rename_album(self, old, new):
        if "album" in self.fail: raise Error("upstream", 502)
        if old in self.albums: self.albums.remove(old); self.albums.add(new)
    def retire_album(self, n): self.albums.discard(n)

class Groups(unittest.TestCase):
    def setUp(self):
        Admin.setUp(self)
        self.shares = FakeShares(); self.a.shares = self.shares

    def gid(self, name): return self.ldap.gid[name]

    def make(self, name="Sales"):
        self.a.create_group("root1", {"name": name})
        self.shares.folders[name] = f"/g/{name}"; self.shares.albums.add(name)
        return self.gid(name)

    def test_create_and_refused_names(self):
        self.a.create_group("root1", {"name": "  Sales   team "})
        self.assertIn("Sales team", [g["name"] for g in self.a.groups()])
        self.shares.folders["Old"] = "/g/Old"
        for bad in ("", "mail", "files", "konbi", "lldap_x", "a/b", "sales TEAM", "Old"):
            with self.assertRaises(Error, msg=bad): self.a.create_group("root1", {"name": bad})

    def test_rename_keeps_the_files_and_follows_everywhere(self):
        gid = self.make(); self.a.set_members("root1", gid, {"add": ["alice"]}); store.set_defaults({"groups": ["mail", "Sales"]})
        self.a.change_group("root1", gid, {"name": "Marketing"})
        self.assertEqual(self.shares.folders, {"Marketing": "/g/Sales"}); self.assertEqual(self.shares.albums, {"Marketing"})
        self.assertIn("Marketing", self.ldap.person("alice")["groups"])
        self.assertEqual(store.defaults()["groups"], ["mail", "Marketing"])

    def test_a_failed_rename_changes_nothing(self):
        gid = self.make(); self.shares.fail = {"album"}
        with self.assertRaises(Error): self.a.change_group("root1", gid, {"name": "Marketing"})
        self.assertEqual(self.shares.folders, {"Sales": "/g/Sales"}); self.assertIn("Sales", self.ldap.gid)

    def test_delete_keeps_the_files_aside(self):
        gid = self.make()
        with self.assertRaises(Error): self.a.delete_group("root1", gid, "sales")
        self.a.delete_group("root1", gid, "Sales")
        self.assertNotIn("Sales", self.ldap.gid); self.assertEqual(self.shares.folders, {"retired-Sales": "/g/Sales"}); self.assertEqual(self.shares.albums, set())

    def test_protected_groups(self):
        for name in ("mail", "files", "konbi", "lldap_admin"):
            with self.assertRaises(Error): self.a.delete_group("root1", self.gid(name), name)
            with self.assertRaises(Error): self.a.change_group("root1", self.gid(name), {"name": "x"})
        for name in ("mail", "files", "lldap_admin"):
            with self.assertRaises(Error): self.a.change_group("root1", self.gid(name), {"mail": "x"})

    def test_members(self):
        gid = self.make()
        self.a.set_members("root1", gid, {"add": ["alice", "root1"]})
        self.assertEqual(next(g for g in self.a.groups() if g["id"] == gid)["uids"], ["alice", "root1"])
        self.a.set_members("root1", gid, {"remove": ["alice"]})
        self.assertNotIn("Sales", self.ldap.person("alice")["groups"])
        with self.assertRaises(Error): self.a.set_members("root1", gid, {"add": ["nobody"]})
        with self.assertRaises(Error): self.a.set_members("root1", self.gid("lldap_admin"), {"remove": ["root1"]})
        self.a.set_members("root1", self.gid("lldap_admin"), {"add": ["alice"], "remove": ["root1"]})
        self.assertIn("lldap_admin", self.ldap.person("alice")["groups"])

    def test_addresses(self):
        gid = self.make(); other = self.make("Other")
        self.a.change_group("root1", gid, {"mail": "sales", "aliases": ["contact"]})
        g = next(g for g in self.a.groups() if g["id"] == gid)
        self.assertEqual((g["mail"], g["aliases"]), ("sales@konbi.test", ["contact@konbi.test"]))
        for bad in ({"mail": "sales"}, {"mail": "alice"}, {"mail": "admin"}, {"mail": "x@elsewhere.org"}, {"mail": "", "aliases": ["y"]}):
            with self.assertRaises(Error, msg=bad): self.a.change_group("root1", other, bad)
        with self.assertRaises(Error): self.a.update("root1", "alice", {"aliases": ["contact"]})
        with self.assertRaises(Error): self.a.change_group("root1", self.gid("konbi"), {"mail": "else"})
        self.a.change_group("root1", gid, {"mail": "", "aliases": []})
        self.assertEqual(next(g for g in self.a.groups() if g["id"] == gid)["mail"], "")

class SecondFactors(unittest.TestCase):
    """admin_mfa.py against a database laid out as Authelia 4.39's."""
    def setUp(self):
        d = tempfile.TemporaryDirectory(); self.addCleanup(d.cleanup)
        p = mock.patch.object(store, "DIR", d.name); p.start(); self.addCleanup(p.stop)
        db = d.name + "/db.sqlite3"
        import admin_mfa, sqlite3
        q = mock.patch.object(admin_mfa, "DB", db); q.start(); self.addCleanup(q.stop)
        with sqlite3.connect(db) as c:
            c.execute("CREATE TABLE totp_configurations (id INTEGER PRIMARY KEY, created_at TEXT, last_used_at TEXT, username TEXT, issuer TEXT, algorithm TEXT, digits INT, period INT, secret BLOB)")
            c.execute("CREATE TABLE webauthn_credentials (id INTEGER PRIMARY KEY, created_at TEXT, last_used_at TEXT, username TEXT, public_key BLOB)")
            c.execute("CREATE TABLE user_preferences (id INTEGER PRIMARY KEY, username TEXT, second_factor_method TEXT)")
            c.execute("INSERT INTO totp_configurations (created_at, last_used_at, username, secret) VALUES ('2026-12-02 08:05:29.48+00:00', '2026-12-04 07:48:45+00:00', 'root1', x'00')")
            c.execute("INSERT INTO webauthn_credentials (created_at, last_used_at, username) VALUES ('2026-12-10 10:00:00+00:00', NULL, 'alice')")
            c.execute("INSERT INTO user_preferences (username, second_factor_method) VALUES ('root1', 'totp')")
        self.ldap = FakeLdap(); self.ldap.users["stalwart"] = {"uid": "stalwart", "mail": "stalwart@konbi.test", "name": "", "created": "", "outside": "", "aliases": []}
        self.a = svc.Admin(self.ldap, FakeSteps(), servers=FakeServers())

    def test_lists_people_with_their_factors_never_a_secret(self):
        got = {p["uid"]: p for p in self.a.second_factors()}
        self.assertEqual(set(got), {"root1", "alice"})                       # no service account
        self.assertEqual(got["root1"]["app"], {"since": "2026-12-02T08:05:29Z", "lastUsed": "2026-12-04T07:48:45Z"})
        self.assertEqual((got["alice"]["app"], got["alice"]["keys"]), (None, 1))
        self.assertNotIn("secret", json.dumps(got))

    def test_reset_asks_for_the_name_and_is_journaled(self):
        with self.assertRaises(Error): self.a.reset_second_factor("root1", "root1", "alice")
        with self.assertRaises(Error): self.a.reset_second_factor("root1", "stalwart", "stalwart")
        self.assertEqual(self.a.reset_second_factor("root1", "root1", "root1"), {"uid": "root1", "reset": True})
        self.assertIsNone(next(p for p in self.a.second_factors() if p["uid"] == "root1")["app"])
        self.assertEqual(store.journal()[-1]["kind"], "second-factor")
        self.assertEqual(self.a.reset_second_factor("root1", "root1", "root1")["reset"], False)

    def test_without_authelias_database(self):
        import admin_mfa
        with mock.patch.object(admin_mfa, "DB", "/nowhere/db.sqlite3"), self.assertRaises(Error) as e: self.a.second_factors()
        self.assertEqual(e.exception.status, 503)

if __name__ == "__main__": unittest.main()
