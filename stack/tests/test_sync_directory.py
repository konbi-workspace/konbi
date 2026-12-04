"""Who finds whom in Contacts (sftpgo-hooks/directory.py), against stand-ins:
  docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" sftpgo-hooks python3 /tests/test_sync_directory.py"""
import sys, unittest
sys.path.insert(0, "/app")
import directory as d

def person(uid, **more): return {"id": uid, "email": f"{uid}@example.org", "displayName": "", "firstName": "", "lastName": "", **more}
def group(i, name, users, mail=True): return {"id": i, "displayName": name, "users": users, "attributes": [{"name": "mail", "value": [f"{name.lower()}@example.org"]}] if mail else []}
ADA = person("ada", displayName="Ada L", firstName="Ada", lastName="L")
BO = person("bo")
CY = person("cy")

def stored(user, card_id, **changed): return {**d.card(user, "book"), "id": card_id, **changed}

class Changes(unittest.TestCase):
    def test_a_new_member_gets_a_card(self):
        create, update, destroy = d.changes([ADA, BO], [], "book")
        self.assertEqual(sorted(c["uid"] for c in create.values()), ["konbi-member-ada", "konbi-member-bo"])
        self.assertEqual((update, destroy), ({}, []))

    def test_an_unchanged_card_is_left_alone(self):
        self.assertEqual(d.changes([ADA], [stored(ADA, "1")], "book"), ({}, {}, []))

    def test_a_changed_address_is_updated(self):
        update = d.changes([{**ADA, "email": "countess@example.org"}], [stored(ADA, "1")], "book")[1]
        self.assertEqual(update["1"]["emails"], {"work": {"address": "countess@example.org"}})

    def test_a_leavers_card_goes_and_other_contacts_stay(self):
        other = {"id": "9", "uid": "somebody", "addressBookIds": {"book": True}}
        self.assertEqual(d.changes([], [stored(ADA, "1"), other], "book"), ({}, {}, ["1"]))

class FakeLdap:
    def __init__(self, groups): self.groups_, self.added = groups, []
    def gql(self, query): return {"groups": self.groups_}
    def remove_from(self, uid, gid):
        g = next(g for g in self.groups_ if g["id"] == gid); g["users"] = [u for u in g["users"] if u["id"] != uid]
    def add_to(self, uid, gid):
        self.added.append((uid, gid)); next(g for g in self.groups_ if g["id"] == gid)["users"].append(person(uid))

class FakeJmap:
    def __init__(self, books): self.books, self.accounts = books, {a: a for a in books}
    def __call__(self, user, password): return self
    forgotten = 0
    def forget(self): self.forgotten += 1
    def book(self, account): return "book"
    def cards(self, account): return list(self.books[account])
    def save(self, account, create, update, destroy):
        self.books[account] = [c for c in self.books[account] if c["id"] not in destroy] + [{**c, "id": f"n{k}"} for k, c in create.items()]
    def who(self, address): return sorted(c["uid"].replace(d.CARD, "") for c in self.books[address])

class Privacy(unittest.TestCase):
    def setUp(self):
        d._members = None
        sync = person(d.ACCOUNT)
        self.groups = [group(1, "mail", [ADA, BO, CY], mail=False), group(2, "files", [ADA, BO, CY], mail=False),
                       group(3, "konbi", [ADA, BO, CY, sync]), group(4, "Sales", [ADA, BO]), group(5, "Quiet", [ADA, CY], mail=False),
                       group(6, "lldap_admin", [ADA], mail=False)]
        self.books = FakeJmap({"konbi@example.org": [stored(ADA, "1"), stored(CY, "2")], "sales@example.org": [stored(CY, "3")]})
        self.ldap = FakeLdap(self.groups)

    def sync(self, private): return d.sync(self.ldap, "pw", ask=lambda a: None, jmap=self.books, private=private)

    def test_the_mail_server_forgets_after_someone_leaves(self):
        self.sync(private=True); self.sync(private=True)
        self.assertEqual(self.books.forgotten, 1)                       # once after a start
        self.groups[3]["users"] = [u for u in self.groups[3]["users"] if u["id"] != "bo"]
        self.sync(private=True)
        self.assertEqual(self.books.forgotten, 2)

    def test_open_lists_everyone_to_the_team_and_empties_the_other_books(self):
        self.sync(private=True)
        self.assertEqual(self.sync(private=False), [])
        self.assertEqual(self.books.who("konbi@example.org"), ["ada", "bo", "cy"])
        self.assertEqual(self.books.who("sales@example.org"), [])
        self.assertFalse([u for u in self.ldap.groups_[3]["users"] if u["id"] == d.ACCOUNT])
        self.assertEqual(self.sync(private=False), [])

    def test_members_of_a_group_are_listed_to_it_alone_and_everyone_to_nobody(self):
        self.assertEqual(self.sync(private=True), [])
        self.assertEqual(self.books.who("sales@example.org"), ["ada", "bo"])
        self.assertEqual(self.books.who("konbi@example.org"), [])
        self.assertEqual(self.ldap.added, [(d.ACCOUNT, 4)])

    def test_a_book_not_seen_yet_is_reported_and_the_others_done(self):
        del self.books.accounts["sales@example.org"]
        failed = self.sync(private=True)
        self.assertEqual(len(failed), 1); self.assertEqual(self.books.who("konbi@example.org"), [])

if __name__ == "__main__":
    unittest.main()
