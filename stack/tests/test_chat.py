"""Unit tests of the Chat service helpers (sftpgo-hooks), no stack needed beyond the image:
  docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" sftpgo-hooks python3 /tests/test_chat.py"""
import os, sys, tempfile, unittest
from unittest import mock
sys.path.insert(0, "/app")
import chat_connect as chat

# As Authelia 4.39 exports it.
EXPORT = """# yaml-language-server: $schema=https://www.authelia.com/schemas/v4.40/json-schema/export.identifiers.json

identifiers:
    - service: openid
      sector_id: ""
      username: alice
      identifier: 11111111-1111-4111-8111-111111111111
    - service: openid
      sector_id: example.com
      username: alice
      identifier: 22222222-2222-4222-8222-222222222222
    - service: other
      sector_id: ""
      username: carol
      identifier: 33333333-3333-4333-8333-333333333333
    - service: openid
      sector_id: ""
      username: "123"
      identifier: 44444444-4444-4444-8444-444444444444
"""

class Subjects(unittest.TestCase):
    def test_only_public_openid_identifiers(self):
        self.assertEqual(chat.parse_subjects(EXPORT), {"alice": "11111111-1111-4111-8111-111111111111",
                                                       "123": "44444444-4444-4444-8444-444444444444"})
        self.assertEqual(chat.parse_subjects(""), {})
    def test_member_list_leaves_out_what_could_split_it(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(chat, "SUBJECTS", d):
            self.assertEqual(chat.subjects(), {})
            chat.share_members({"bob", "alice", "a,b", "x y", "j.doe@x"})
            with open(os.path.join(d, "members")) as f: self.assertEqual(f.read(), "alice,bob,j.doe@x")

class Link(unittest.TestCase):
    def test_links_once_and_again_when_the_identifier_changes(self):
        rec, calls = {"id": "U1"}, []
        with mock.patch.object(chat, "operator", lambda *a: calls.append(a)), mock.patch.object(chat, "save"), \
             mock.patch.object(chat, "PROVIDER", "authelia"):
            for subject in (None, "s1", "s1", "s2"): chat.link("alice", rec, subject, {})
        self.assertEqual(calls, [("LinkUserExternalIdentity", {"userId": "U1", "providerId": "authelia", "subject": s}) for s in ("s1", "s2")])
        self.assertEqual(rec["subject"], "s2")
    def test_a_refused_link_is_tried_again(self):
        rec = {"id": "U1"}
        def refuse(*a): raise chat.Error("already_exists")
        with mock.patch.object(chat, "operator", refuse), self.assertRaises(chat.Error):
            chat.link("alice", rec, "s1", {})
        self.assertNotIn("subject", rec)

if __name__ == "__main__":
    unittest.main()
