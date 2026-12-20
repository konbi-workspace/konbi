"""Whom a request for a plugin's key is for (sftpgo-hooks provision.py), against a stand-in
for the directory; no stack needed beyond the image:
  docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" sftpgo-hooks python3 /tests/test_provision.py"""
import sys, unittest
sys.path.insert(0, "/app")
import provision

# ada's address starts with another person's username (an address change).
OWNERS = {"countess@example.org": ["ada"], "twice@example.org": ["ada", "bob"]}
named = lambda username: provision.uid_of(username, lambda mail: OWNERS.get(mail, []))

class SignedIn(unittest.TestCase):
    def test_an_address_names_its_owner(self):
        self.assertEqual(named("Countess@example.org"), "ada")                # not the person named countess

    def test_a_username_names_itself(self):
        self.assertEqual(named(" Ada "), "ada")

    def test_anything_else_names_nobody(self):
        for unknown in ("ada@example.org", "nobody@example.org", "twice@example.org", "x y", "a", "", None):
            with self.subTest(unknown=unknown):
                self.assertEqual(named(unknown), "")

if __name__ == "__main__":
    unittest.main()
