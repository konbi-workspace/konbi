"""What an install makes: which accounts (scripts/seed-lldap.py) and how the Immich key is
kept (scripts/setup-immich.py). Run from the stack folder: python3 -I tests/test_install.py"""
import importlib.util, os, tempfile, unittest

SCRIPTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts")
def load(name):
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), os.path.join(SCRIPTS, f"{name}.py"))
    module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module); return module
seed, immich, configure = load("seed-lldap"), load("setup-immich"), load("configure")

class Accounts(unittest.TestCase):
    env = {"MAIL_DOMAIN": "example.org", "ADMIN_USER": "ada"}

    def test_an_install_has_the_services_and_one_person(self):
        made = seed.accounts(self.env)
        self.assertEqual([a[0] for a in made], ["stalwart", "authelia", "sftpgo", "konbi-vault", "konbi-vpn", "konbi-backups", "konbi-chat", "konbi-booking", "booking", "konbi-news", "backup-reader", "konbi-import", "import-writer", "webmail-signin", "directory-sync", "mail-admin", "mailer", "ada"])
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

class Brand(unittest.TestCase):
    given = {"BASE_DOMAIN": "Acme.example.org", "ADMIN_USER": "ada", "BRAND_NAME": "Acme & Co's"}

    def written(self, **more):
        s, logo = configure.settings({**self.given, **more}, False)
        with open(os.path.join(SCRIPTS, "..", ".env.example")) as f: return configure.render(f.read(), s)

    def test_settings_and_their_defaults(self):
        text = self.written()
        for line in ('BASE_DOMAIN=acme.example.org', 'MAIL_DOMAIN=acme.example.org', 'ADMIN_USER=ada', 'TEAM_NAME=team',
                     'BRAND_NAME="Acme & Co\'s"', 'BRAND_COLOR="#0f172a"', 'LDAP_BASE_DN=dc=acme,dc=example,dc=org', 'ICONS_DIR=./brand/icons', 'DIRECTORY=open'):
            self.assertIn("\n" + line + "\n", text)
        self.assertIn("\n# CLOUDFLARE_API_TOKEN=\n", text)

    def test_refused_values(self):
        for bad in ({"BRAND_NAME": 'a"b'}, {"BRAND_NAME": "a$b"}, {"BRAND_NAME": ""}, {"TEAM_NAME": "files"}, {"TEAM_NAME": "My Team"},
                    {"ADMIN_USER": "team"}, {"BASE_DOMAIN": "example.com"}, {"BRAND_COLOR": "blue"}, {"DIRECTORY": "closed"}, {"BRAND_LOGO": "/nowhere.svg"}):
            with self.assertRaises(SystemExit, msg=bad): self.written(**bad)

    def test_the_team_is_everyones_group(self):
        made = seed.accounts({"MAIL_DOMAIN": "example.org", "ADMIN_USER": "ada", "TEAM_NAME": "crew", "BRAND_NAME": "Acme Co"})
        self.assertIn("crew", made[-1][4])
        self.assertFalse([a for a in made if "konbi" in a[4] or "konbi" in a[2]])
        with self.assertRaises(SystemExit): seed.accounts({"MAIL_DOMAIN": "example.org", "ADMIN_USER": "crew", "TEAM_NAME": "crew"})

    def test_an_env_without_them_is_konbi(self):
        self.assertIn("konbi", seed.accounts({"MAIL_DOMAIN": "example.org", "ADMIN_USER": "ada"})[-1][4])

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

class SignInPage(unittest.TestCase):
    """The look of the sign-in page (signin/) is loaded by a few lines Caddy answers with."""
    def test_the_proxy_loads_authelias_own_script_and_ours(self):
        import re
        caddy = open("caddy/Caddyfile").read()
        entry = re.search(r"path /static/js/(index\.[\w-]+\.js)", caddy)[1]
        lines = re.search(r"respond `(import .*)`", caddy)[1]
        self.assertEqual(lines.count(f'"./{entry}?konbi=orig"'), 2)
        self.assertIn('import("/konbi-signin/signin.js").catch', lines)     # without it the page still works

    def test_it_travels_with_the_stack(self):
        self.assertIn("./signin:/etc/caddy/signin:ro", open("compose.yaml").read())
        self.assertEqual(open("scripts/send.sh").read().count(" signin "), 2)
        for name in ("signin.js", "theme.css", "geist.woff2", "LICENCE.txt"): self.assertTrue(os.path.exists(f"signin/{name}"), name)

if __name__ == "__main__":
    unittest.main()
