"""The names of the Immich keys and accounts made for people (sftpgo-hooks
immich_connect.py), no stack needed beyond the image:
  docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" sftpgo-hooks python3 /tests/test_immich_keys.py"""
import sys, unittest
from unittest import mock
sys.path.insert(0, "/app")
import immich_connect as ic

INFO = ("alice", "alice@konbi.test", [], [], "Alice Martin")

class Immich:
    """Stands in for Immich: one person's keys, and the accounts asked to be made."""
    def __init__(self, known=True):
        self.keys, self.accounts, self.known, self.n = {}, [], known, 0

    def __call__(self, method, path, body=None, key=None, token=None):
        if (method, path) == ("GET", "/admin/users"): return 200, [{"id": "u1", "email": INFO[1]}] if self.known else []
        if (method, path) == ("POST", "/admin/users"):
            self.accounts.append(body["name"]); return 201, {"id": "u1"}
        if (method, path) == ("GET", "/api-keys"): return 200, [{"id": i, "name": n} for i, n in self.keys.items()]
        if (method, path) == ("POST", "/api-keys"):
            self.n += 1; self.keys[str(self.n)] = body["name"]; return 201, {"secret": f"s{self.n}"}
        if method == "DELETE" and path.startswith("/api-keys/"):
            del self.keys[path.rsplit("/", 1)[1]]; return 204, None
        raise AssertionError((method, path))

class Keys(unittest.TestCase):
    def issue(self, immich, **kw):
        with mock.patch.object(ic, "immich", immich), mock.patch.object(ic, "as_user", lambda user, email, act: act("t")):
            return ic.ImmichBackend().issue("alice", INFO, **kw)

    def test_the_plugins_key_has_the_plugins_name(self):
        immich = Immich(); self.issue(immich)
        self.assertEqual(list(immich.keys.values()), [ic.KEY_NAME])

    def test_the_key_may_read_people_for_photos_faces(self):
        for p in ("person.read", "person.update", "person.statistics"): self.assertIn(p, ic.PERMISSIONS)

    def test_another_name_leaves_the_plugins_key(self):
        immich = Immich(); self.issue(immich); self.issue(immich, name="konbi example")
        self.assertEqual(sorted(immich.keys.values()), sorted([ic.KEY_NAME, "konbi example"]))

    def test_asking_again_replaces_only_that_name(self):
        immich = Immich(); self.issue(immich); self.issue(immich, name="konbi example"); self.issue(immich)
        self.assertEqual(immich.keys, {"2": "konbi example", "3": ic.KEY_NAME})

    def test_a_new_account_is_named_after_the_person(self):
        immich = Immich(known=False); self.issue(immich, name="konbi example")
        self.assertEqual(immich.accounts, ["Alice Martin"])

if __name__ == "__main__":
    unittest.main()
