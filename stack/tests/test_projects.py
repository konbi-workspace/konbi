"""Unit tests of the Projects service helpers (sftpgo-hooks), no stack needed beyond the image:
  docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" sftpgo-hooks python3 /tests/test_projects.py"""
import base64, json, os, shutil, sys, tempfile, time, unittest, urllib.parse
sys.path.insert(0, "/app")
import connect, hooks, mail_linker as ml, places, project_folders as pf, projects as pr, vikunja_connect as vc

class Names(unittest.TestCase):
    def test_slug_keeps_ascii(self):
        self.assertEqual(pr.slug("Rénovation Café Lumière"), "renovation-cafe-lumiere")
        self.assertEqual(pr.slug("Dupont & fils (2)"), "dupont-fils-2")
        self.assertEqual(pr.slug("Folders"), "folders-project")          # /projects/folders is a route
    def test_accents_allowed_separators_refused(self):
        self.assertEqual(pr.clean_name("  Lumière   café "), "Lumière café")
        for bad in ("", "a/b", "a\\b", "..", "x:y", "konbi", "mail", "lldap_admin"):
            with self.assertRaises(pr.Error, msg=bad): pr.clean_name(bad)

class Folders(unittest.TestCase):
    def test_directory_bit(self):
        self.assertTrue(pr.is_dir({"mode": 2147484141}))        # as SFTPGo 2.7 lists a folder
        self.assertFalse(pr.is_dir({"mode": 420}))
    def test_new_folder_never_reuses_a_directory(self):
        d = hooks.GROUPS_DIR
        self.assertEqual(hooks.free_path("Villa", set()), f"{d}/Villa")
        self.assertEqual(hooks.free_path("Villa", {f"{d}/Villa", f"{d}/Villa (2)"}), f"{d}/Villa (3)")

class Files(unittest.TestCase):
    """A project's files are listed with a key of our own, replaced when it stops working."""
    def setUp(self):
        self.real = (connect.sftpgo, pr._sftpgo_key); self.keys = []; pr._keys.clear()
        pr._sftpgo_key = lambda uid: pr._keys.setdefault(uid, self.keys.pop(0))
    def tearDown(self): connect.sftpgo, pr._sftpgo_key = self.real; pr._keys.clear()
    def server(self, method, path, body=None, auth="admin", key=None):
        if key != "good": return 400, {"error": "the provided api key is not valid"}          # as SFTPGo 2.7
        return 200, [{"name": "brief.txt", "mode": 420, "last_modified": "2026-11-27T00:00:00Z"}]
    def test_a_replaced_key_is_renewed(self):
        connect.sftpgo = self.server; self.keys = ["old", "good"]
        self.assertEqual([f["name"] for f in pr.recent_files("alice", "/Villa")], ["brief.txt"])
    def test_a_listing_that_fails_is_not_an_empty_folder(self):
        connect.sftpgo = self.server; self.keys = ["old", "older"]
        with self.assertRaises(pr.Error): pr.recent_files("alice", "/Villa")

class LinkedFolders(unittest.TestCase):
    """project_folders.py: a project's folder is followed wherever it is moved."""
    def setUp(self):
        self.root = tempfile.mkdtemp(); pf._missing.clear()
        self.home, self.team = f"{self.root}/data/alice", f"{self.root}/groups/konbi"
        os.makedirs(f"{self.home}/Clients/Dupont/plans"); os.makedirs(self.team)
        self.roots = [(self.home, "/"), (self.team, "/konbi")]
        self.link = {"path": f"{self.home}/Clients/Dupont"} | pf.identity(f"{self.home}/Clients/Dupont")
    def tearDown(self): shutil.rmtree(self.root)
    def where(self): return pf.locate(self.link, (f"{self.root}/data", f"{self.root}/groups"))
    def test_moved_to_shared_space_and_renamed(self):
        self.assertEqual(self.where(), f"{self.home}/Clients/Dupont")
        os.rename(f"{self.home}/Clients/Dupont", f"{self.team}/Dupont villa")
        self.assertEqual(self.where(), f"{self.team}/Dupont villa")
        self.assertEqual(self.link["path"], f"{self.team}/Dupont villa")
    def test_moved_with_its_parent(self):
        os.rename(f"{self.home}/Clients", f"{self.home}/Customers")
        self.assertEqual(self.where(), f"{self.home}/Customers/Dupont")
    def test_a_new_folder_at_the_old_path_is_not_it(self):
        os.rename(f"{self.home}/Clients/Dupont", f"{self.team}/Dupont")
        os.mkdir(f"{self.home}/Clients/Dupont")
        self.assertEqual(self.where(), f"{self.team}/Dupont")
    def test_deleted_is_missing_even_if_made_again(self):
        shutil.rmtree(f"{self.home}/Clients/Dupont")
        self.assertIsNone(self.where())
        time.sleep(0.05)                 # creation times tick every few milliseconds
        os.mkdir(f"{self.home}/Clients/Dupont"); pf._missing.clear()
        self.assertIsNone(self.where())
    def test_copied_to_another_disk_keeps_the_path(self):
        self.link.update(ino=1, born=1, dev=self.link["dev"] + 1)          # as after a restore elsewhere
        self.assertEqual(self.where(), f"{self.home}/Clients/Dupont")
        self.assertEqual(self.link["ino"], os.stat(f"{self.home}/Clients/Dupont").st_ino)
    def test_drive_paths(self):
        self.assertEqual(pf.to_disk(self.roots, "/Clients/Dupont"), f"{self.home}/Clients/Dupont")
        self.assertEqual(pf.to_disk(self.roots, "/konbi"), self.team)
        self.assertEqual(pf.to_disk(self.roots, "/"), self.home)
        self.assertIsNone(pf.to_disk(self.roots, "/Clients/none"))
        self.assertEqual(pf.to_drive(self.roots, f"{self.team}/Dupont"), "/konbi/Dupont")
        self.assertEqual(pf.to_drive(self.roots, self.home), "/")
        self.assertIsNone(pf.to_drive(self.roots, f"{self.root}/data/bob/x"))
        self.assertIsNone(pf.to_drive(self.roots, f"{self.home}-other/x"))
    def test_no_way_out_of_ones_files(self):
        for bad in ("/..", "/Clients/../../bob", "", None, 4): self.assertIsNone(pf.normal(bad), bad)
        self.assertEqual(pf.normal("//Clients///Dupont/"), "/Clients/Dupont")
        os.symlink(self.team, f"{self.home}/shortcut")
        self.assertIsNone(pf.to_disk(self.roots, "/shortcut"))
        self.assertIsNone(pf.identity(f"{self.home}/shortcut"))

class SharedPlaces(unittest.TestCase):
    """places.py: shared folders kept in a person's own folders. SFTPGo is faked."""
    def setUp(self):
        self.root = tempfile.mkdtemp(); self.home = f"{self.root}/alice"
        for d in ("Projets", "Projets 2026", "Mine"): os.makedirs(f"{self.home}/{d}")
        self.real = (places.STATE, pf.HOME_ROOT, connect.sftpgo, connect.issue_key, hooks.lookup)
        places.STATE, pf.HOME_ROOT = f"{self.root}/places.json", self.root
        self.user = {"username": "alice", "permissions": {"/": ["*"], "/Villa": ["*"], "/konbi": ["*"]}, "virtual_folders": [
            {"name": "group-Villa", "virtual_path": "/Villa"}, {"name": "group-konbi", "virtual_path": "/konbi"}, {"name": "other", "virtual_path": "/x"}]}
        self.refuse_move, self.during = False, None
        def sftpgo(method, path, body=None, auth="admin", key=None):
            if method == "GET": return 200, json.loads(json.dumps(self.user))
            if method == "PUT": self.user = body; return 200, None
            self.during = sorted(places.mounted(self.user))          # POST: the rename
            if self.refuse_move: return 403, None
            q = urllib.parse.parse_qs(urllib.parse.urlsplit(path).query)
            os.rename(self.home + q["path"][0], self.home + q["target"][0]); return 200, None
        connect.sftpgo, connect.issue_key, hooks.lookup = sftpgo, lambda *a, **k: "key", lambda uid: None
    def tearDown(self):
        places.STATE, pf.HOME_ROOT, connect.sftpgo, connect.issue_key, hooks.lookup = self.real; shutil.rmtree(self.root)
    def at(self): return sorted(places.mounted(self.user))
    def code(self, src, dst):
        with self.assertRaises(places.Error) as e: places.move("alice", src, dst)
        return e.exception.code
    def test_a_shared_folder_moves_into_my_folder_and_back(self):
        places.move("alice", "/Villa", "/Projets/Villa")
        self.assertEqual(self.at(), ["/Projets/Villa", "/konbi", "/x"][:2])
        self.assertEqual(places.where("alice", "Villa"), "/Projets/Villa")
        self.assertEqual(places.where("bob", "Villa"), "/Villa")            # only for me
        self.assertEqual(sorted(self.user["permissions"]), ["/", "/Projets/Villa", "/konbi"])
        self.assertIn({"name": "other", "virtual_path": "/x"}, self.user["virtual_folders"])
        places.move("alice", "/Projets/Villa", "/Villa")
        self.assertEqual(self.at(), ["/Villa", "/konbi"]); self.assertEqual(places.load(), {})
    def test_moving_my_folder_takes_the_shared_ones_along(self):
        places.move("alice", "/Villa", "/Projets/Villa")
        places.move("alice", "/Projets", "/Mine/Clients")
        self.assertEqual(self.during, ["/konbi"])                            # out of the way during the rename
        self.assertEqual(self.at(), ["/Mine/Clients/Villa", "/konbi"])
        self.assertTrue(os.path.isdir(f"{self.home}/Mine/Clients"))
    def test_a_refused_rename_leaves_everything(self):
        places.move("alice", "/Villa", "/Projets/Villa"); self.refuse_move = True
        self.assertEqual(self.code("/Projets", "/Elsewhere"), "upstream")
        self.assertEqual(self.at(), ["/Projets/Villa", "/konbi"])
    def test_what_is_refused(self):
        self.assertEqual(self.code("/Mine", "/Projets/Mine"), "not shared")         # an ordinary move
        self.assertEqual(self.code("/konbi/sub", "/Projets/sub"), "not shared")
        self.assertEqual(self.code("/Villa", "/konbi/Villa"), "inside shared")
        self.assertEqual(self.code("/Villa", "/Projets/Other name"), "keeps name")
        self.assertEqual(self.code("/Villa", "/none/Villa"), "not found")
        self.assertEqual(self.code("/Villa", "/konbi"), "exists")
        self.assertEqual(self.code("/Villa", "/Villa/inside"), "bad path")
        os.mkdir(f"{self.home}/Projets/Villa")
        self.assertEqual(self.code("/Villa", "/Projets/Villa"), "exists")
        self.assertEqual(self.at(), ["/Villa", "/konbi"])
    def test_my_own_folder_at_that_path_stays_in_sight(self):
        places.save("alice", {"Villa": "/Projets"}); os.mkdir(f"{self.home}/Projets/Villa")
        self.assertEqual(places.where("alice", "Villa"), "/Villa")
    def test_a_renamed_group_stays_where_it_was(self):
        places.save("alice", {"Villa": "/Projets"}); places.renamed("Villa", "Villa Rose")
        self.assertEqual(places.where("alice", "Villa Rose"), "/Projets/Villa Rose")

VILLA = {"slug": "villa", "ref": "2026-014", "contacts": [{"email": "ana@client.test"}, {"email": "sam@sub.test"}]}
CAFE = {"slug": "cafe", "ref": "2026", "contacts": [{"email": "sam@sub.test"}]}

def mail(content="", people=(), bulk=False): return {"content": content, "people": set(people), "bulk": bulk}

class Linking(unittest.TestCase):
    def pick(self, m, thread=()):
        p = ml.pick(m, [VILLA, CAFE], set(thread)); return p and p["slug"]
    def test_reference_is_a_whole_word_and_not_a_bare_number(self):
        self.assertTrue(ml.has_ref("Devis (2026-014).", "2026-014"))
        for text in ("2026-0145", "x2026-014", "2026-014-b"): self.assertFalse(ml.has_ref(text, "2026-014"), text)
        self.assertFalse(ml.has_ref("In 2026 we", "2026"))
        self.assertFalse(ml.has_ref("the villa", "villa"))
    def test_contact_of_one_project(self):
        self.assertEqual(self.pick(mail(people=["ana@client.test"])), "villa")
        self.assertIsNone(self.pick(mail(people=["sam@sub.test"])))                        # in both
        self.assertIsNone(self.pick(mail(people=["ana@client.test"], bulk=True)))
    def test_reply_then_reference_then_contact(self):
        self.assertEqual(self.pick(mail("2026-014", ["sam@sub.test"]), ["p-cafe"]), "cafe")
        self.assertEqual(self.pick(mail("2026-014", ["sam@sub.test"])), "villa")
    def test_two_projects_means_none(self):
        self.assertIsNone(self.pick(mail("2026-014", ["ana@client.test"]), ["p-cafe", "p-villa"]))
    def test_reading_a_message(self):
        raw = (b"From: Ana <Ana@Client.test>\r\nTo: me@konbi.test\r\nSubject: Re: quote\r\nMessage-ID: <b@x>\r\n"
               b"In-Reply-To: <a@x>\r\nReferences: <z@x> <a@x>\r\n\r\nhello")
        m = ml.parse(raw, sent=False)
        self.assertEqual((m["id"], m["refs"], m["people"], m["bulk"]), ("b@x", ["a@x", "z@x", "a@x"], {"ana@client.test"}, False))
        self.assertEqual(ml.parse(raw, sent=True)["people"], {"me@konbi.test"})

def token(exp):
    return "h." + base64.urlsafe_b64encode(json.dumps({"exp": exp}).encode()).decode().rstrip("=") + ".s"

class Sessions(unittest.TestCase):
    def setUp(self):
        self.calls, self.real = [], vc.login
        vc._sessions.clear()
        vc.login = lambda u, p: (self.calls.append(u), token(time.time() + 600))[1]
    def tearDown(self): vc.login = self.real
    def test_reused_until_the_password_changes(self):
        a = vc.session("lip", "one"); self.assertEqual(vc.session("lip", "one"), a)
        vc.session("lip", "two")
        self.assertEqual(len(self.calls), 2)
    def test_expired_token_is_not_reused(self):
        vc.login = lambda u, p: (self.calls.append(u), token(time.time() + 5))[1]
        vc.session("lip", "one"); vc.session("lip", "one")
        self.assertEqual(len(self.calls), 2)

if __name__ == "__main__": unittest.main()
