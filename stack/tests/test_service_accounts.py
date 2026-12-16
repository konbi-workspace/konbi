"""Every service account seed-lldap.py creates with an address on the mail domain must be known where
names are reserved and where people are told apart from service accounts. No dependencies:
  python3 stack/tests/test_service_accounts.py"""
import ast, os, pathlib, unittest

STACK = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")

def tree(path): return ast.parse(pathlib.Path(STACK, path).read_text())
def strings(node): return {n.value for n in ast.walk(node) if isinstance(n, ast.Constant) and isinstance(n.value, str)}
def assigned(path, name):
    return next(strings(n.value) for n in ast.walk(tree(path))
                if isinstance(n, ast.Assign) and any(isinstance(t, ast.Name) and t.id == name for t in n.targets))

def on_the_mail_domain():
    """The uids of `services` whose address is x@{mail}; x@service.{mail} is told apart by its domain."""
    services = next(n.value for n in ast.walk(tree("scripts/seed-lldap.py"))
                    if isinstance(n, ast.Assign) and any(isinstance(t, ast.Name) and t.id == "services" for t in n.targets))
    found = set()
    for account in services.elts:
        uid, email = account.elts[0].value, account.elts[1]
        if "@service." not in ast.unparse(email): found.add(uid)
    return found

class ServiceAccounts(unittest.TestCase):
    def check(self, known, where):
        missing = sorted(on_the_mail_domain() - known)
        self.assertEqual(missing, [], f"created by seed-lldap.py but missing from {where}")
    def test_found_some(self): self.assertIn("directory-sync", on_the_mail_domain())
    def test_not_shown_as_people(self):
        self.check(assigned("sftpgo-hooks/admin_service.py", "SERVICE_ACCOUNTS"), "SERVICE_ACCOUNTS in admin_service.py")
    def test_reserved_in_admin(self):
        self.check(assigned("sftpgo-hooks/admin_service.py", "RESERVED"), "RESERVED in admin_service.py")
    def test_reserved_at_install(self):
        self.check(assigned("scripts/configure.py", "RESERVED"), "RESERVED in configure.py")
    def test_not_a_team_name(self):
        fn = next(n for n in ast.walk(tree("scripts/seed-lldap.py")) if isinstance(n, ast.FunctionDef) and n.name == "team_name")
        self.check(strings(fn), "team_name() in seed-lldap.py")

if __name__ == "__main__": unittest.main(verbosity=2)
