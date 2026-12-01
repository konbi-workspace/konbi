"""Which cards the directory sync adds, changes and removes (scripts/sync-directory.py),
against a stand-in address book. Run from the stack folder:
python3 -I tests/test_sync_directory.py"""
import importlib.util, os, unittest

PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts", "sync-directory.py")
spec = importlib.util.spec_from_file_location("sync_directory", PATH)
sync = importlib.util.module_from_spec(spec); spec.loader.exec_module(sync)

ADA = {"id": "ada", "email": "ada@example.org", "displayName": "Ada L", "firstName": "Ada", "lastName": "L"}
BO = {"id": "bo", "email": "bo@example.org", "displayName": "", "firstName": "", "lastName": ""}

def stored(user, card_id, **changed):
    return {**sync.card(user, "book"), "id": card_id, **changed}

class Changes(unittest.TestCase):
    def test_a_new_member_gets_a_card(self):
        create, update, destroy = sync.changes([ADA, BO], [], "book")
        self.assertEqual(sorted(c["uid"] for c in create.values()), ["konbi-member-ada", "konbi-member-bo"])
        self.assertEqual((update, destroy), ({}, []))
        self.assertEqual(sync.card(BO, "book")["name"], {"full": "bo"})

    def test_an_unchanged_card_is_left_alone(self):
        self.assertEqual(sync.changes([ADA], [stored(ADA, "1")], "book"), ({}, {}, []))

    def test_a_changed_name_or_address_is_updated(self):
        create, update, destroy = sync.changes([{**ADA, "email": "countess@example.org"}], [stored(ADA, "1")], "book")
        self.assertEqual((create, list(update), destroy), ({}, ["1"], []))
        self.assertEqual(update["1"]["emails"], {"work": {"address": "countess@example.org"}})
        self.assertEqual(list(sync.changes([{**ADA, "displayName": "Ada King"}], [stored(ADA, "1")], "book")[1]), ["1"])

    def test_someone_who_left_loses_their_card(self):
        self.assertEqual(sync.changes([], [stored(ADA, "1")], "book"), ({}, {}, ["1"]))

    def test_a_second_card_for_a_member_goes(self):
        self.assertEqual(sync.changes([ADA], [stored(ADA, "1"), stored(ADA, "2")], "book")[2], ["2"])

    def test_other_contacts_are_never_touched(self):
        others = [{"id": "9", "uid": "urn:uuid:1", "name": {"full": "A client"}}, {"id": "8"}]
        self.assertEqual(sync.changes([], others, "book"), ({}, {}, []))

class Book(unittest.TestCase):
    """AddressBook's paging, without a server."""
    def test_reads_every_page_and_saves_in_parts(self):
        calls = []
        class Fake(sync.AddressBook):
            def __init__(self): self.max_get, self.max_set = 2, 2
            def call(self, method, args):
                calls.append((method, args))
                if method == "ContactCard/query": return {"ids": ["a", "b", "c"][args["position"]:args["position"] + args["limit"]]}
                if method == "ContactCard/get": return {"list": [{"id": i} for i in args["ids"]]}
                return {}
        book = Fake()
        self.assertEqual([c["id"] for c in book.cards()], ["a", "b", "c"])
        calls.clear()
        book.save({"c0": {}}, {"a": {}}, ["b", "c"])
        self.assertEqual([(len(a["create"]), len(a["update"]), len(a["destroy"])) for _, a in calls], [(1, 1, 0), (0, 0, 2)])

if __name__ == "__main__":
    unittest.main()
