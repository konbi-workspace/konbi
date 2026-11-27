"""Unit tests of the Projects service helpers (sftpgo-hooks), no stack needed beyond the image:
  docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" sftpgo-hooks python3 /tests/test_projects.py"""
import base64, json, sys, time, unittest
sys.path.insert(0, "/app")
import hooks, projects as pr, vikunja_connect as vc

class Names(unittest.TestCase):
    def test_slug_keeps_ascii(self):
        self.assertEqual(pr.slug("Rénovation Café Lumière"), "renovation-cafe-lumiere")
        self.assertEqual(pr.slug("Dupont & fils (2)"), "dupont-fils-2")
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
