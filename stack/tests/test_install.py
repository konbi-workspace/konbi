"""What an install makes: which accounts (scripts/seed-lldap.py) and how the Immich key is
kept (scripts/setup-immich.py). Run from the stack folder: python3 -I tests/test_install.py"""
import importlib.util, os, tempfile, unittest

SCRIPTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts")
def load(name):
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), os.path.join(SCRIPTS, f"{name}.py"))
    module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module); return module
seed, immich = load("seed-lldap"), load("setup-immich")

class Accounts(unittest.TestCase):
    env = {"MAIL_DOMAIN": "example.org", "ADMIN_USER": "ada"}

    def test_an_install_has_the_services_and_one_person(self):
        made = seed.accounts(self.env)
        self.assertEqual([a[0] for a in made], ["stalwart", "authelia", "sftpgo", "webmail-signin", "directory-sync", "ada"])
        self.assertEqual([a[0] for a in made if a[6]], ["ada"])          # only their password is kept
        self.assertIn("lldap_admin", made[-1][4])
        self.assertEqual([a[0] for a in made if "lldap_admin" in a[4]], ["ada"])

    def test_test_users_only_with_their_password_set(self):
        self.assertEqual([a[0] for a in seed.accounts({**self.env, "TEST_USER_PASSWORD": ""})][-1:], ["ada"])
        names = [a[0] for a in seed.accounts({**self.env, "TEST_USER_PASSWORD": "x"})]
        self.assertTrue({"alice", "bob", "ada"} <= set(names))

    def test_the_first_person_needs_a_name_of_their_own(self):
        for name in ("", "changeme", "admin", "stalwart", "directory-sync", "konbi", "postmaster", "info", "Ada", "a b"):
            with self.assertRaises(SystemExit, msg=name): seed.accounts({**self.env, "ADMIN_USER": name})

class Key(unittest.TestCase):
    def saved(self, before):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, ".env")
            with open(path, "w") as f: f.write(before)
            os.chmod(path, 0o600)
            immich.save(path, "KEY", "new")
            self.assertEqual(os.stat(path).st_mode & 0o777, 0o600)
            with open(path) as f: return f.read()

    def test_replaces_the_line_read(self):
        self.assertEqual(self.saved("A=1\nKEY=\nB=2\n"), "A=1\nKEY=new\nB=2\n")
        self.assertEqual(self.saved("KEY=first\nKEY=last\n"), "KEY=first\nKEY=new\n")

    def test_adds_it_where_missing(self):
        self.assertEqual(self.saved("A=1\n"), "A=1\nKEY=new\n")
        self.assertEqual(self.saved("A=1"), "A=1\nKEY=new\n")

if __name__ == "__main__":
    unittest.main()
