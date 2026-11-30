"""Which mailbox the mail services open when acting for a person (sftpgo-hooks mail_access.py),
against a stand-in for the directory; no stack needed beyond the image:
  docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" sftpgo-hooks python3 /tests/test_mail_access.py"""
import sys, unittest
sys.path.insert(0, "/app")
import mail_access

# ada's address starts with another name than their username (an address change).
PEOPLE = {"ada": ("dn", "Countess@example.org"), "bob": ("dn", ""), "eve": ("dn", "e%x@example.org")}

class SignIn(unittest.TestCase):
    def test_acts_for_the_persons_own_address(self):
        self.assertEqual(mail_access.sign_in("ada", PEOPLE.get), "countess@example.org%" + mail_access.USER)

    def test_nobody_without_an_address(self):
        for uid in ("bob", "eve", "nobody"):
            with self.subTest(uid=uid), self.assertRaises(LookupError):
                mail_access.sign_in(uid, PEOPLE.get)

if __name__ == "__main__":
    unittest.main()
